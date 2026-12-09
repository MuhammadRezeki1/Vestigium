export type WhatsAppProvider = 'mock' | 'meta' | 'waha';

export interface WhatsAppConfig {
  provider: WhatsAppProvider;
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  templateLanguage?: string;
  graphApiVersion?: string;
  wahaBaseUrl?: string;
  wahaApiKey?: string;
  wahaSession?: string;
}

export interface SendReportDocumentInput {
  to: string;
  pdf: Buffer;
  filename: string;
  bodyParameters: string[];
  caption?: string;
}

export interface WhatsAppSendResult {
  status: 'submitted' | 'failed' | 'uncertain';
  waMessageId?: string;
  providerStatus?: number;
  errorCode?: string;
  errorMessage?: string;
  simulated?: boolean;
}

const GRAPH_BASE = 'https://graph.facebook.com';

/**
 * Adapter WhatsApp. Mock tidak pernah mengklaim delivered; ia hanya mencatat
 * payload sebagai submitted (simulasi) agar status historis jujur.
 */
export async function sendReportDocument(
  input: SendReportDocumentInput,
  config: WhatsAppConfig
): Promise<WhatsAppSendResult> {
  if (config.provider === 'mock') {
    const waMessageId = `mock_wamid_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    console.info('[WhatsApp MOCK] Simulasi pengiriman laporan (TIDAK dikirim ke nomor nyata)', {
      filename: input.filename,
      waMessageId,
      template: config.templateName,
    });
    return {
      status: 'submitted',
      waMessageId,
      simulated: true,
      providerStatus: 200,
    };
  }

  if (config.provider === 'waha') {
    if (!config.wahaBaseUrl || !config.wahaApiKey) {
      return { status: 'failed', errorCode: 'WA_NOT_CONFIGURED', errorMessage: 'WAHA is not configured' };
    }
    if (!/^\+[1-9]\d{7,14}$/.test(input.to)) {
      return { status: 'failed', errorCode: 'WA_INVALID_RECIPIENT', errorMessage: 'Recipient must be E.164' };
    }
    try {
      const sessionResponse = await fetch(`${config.wahaBaseUrl.replace(/\/$/, '')}/api/sessions/${encodeURIComponent(config.wahaSession || 'default')}`, {
        headers: { 'X-Api-Key': config.wahaApiKey }, signal: AbortSignal.timeout(8000),
      });
      if (!sessionResponse.ok) return { status: 'failed', errorCode: 'WAHA_SESSION_UNAVAILABLE', providerStatus: sessionResponse.status };
      const session = await sessionResponse.json() as { status?: string };
      if (session.status !== 'WORKING') return { status: 'failed', errorCode: 'WAHA_SESSION_NOT_READY', errorMessage: 'Scan the WhatsApp QR code first' };
      const chatId = `${input.to.slice(1)}@c.us`;
      const setPresence = async (presence: 'typing' | 'paused') => {
        try {
          await fetch(`${config.wahaBaseUrl!.replace(/\/$/, '')}/api/${encodeURIComponent(config.wahaSession || 'default')}/presence`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Api-Key': config.wahaApiKey! },
            body: JSON.stringify({ chatId, presence }),
            signal: AbortSignal.timeout(2000),
          });
        } catch { /* Presence is optional; delivery status remains based on sendFile. */ }
      };
      await setPresence('typing');
      let response: Response;
      try { response = await fetch(`${config.wahaBaseUrl.replace(/\/$/, '')}/api/sendFile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': config.wahaApiKey },
        body: JSON.stringify({
          session: config.wahaSession || 'default',
          chatId,
          caption: (input.caption || input.bodyParameters.join(' — ')).slice(0, 1024),
          file: { mimetype: 'application/pdf', filename: input.filename, data: input.pdf.toString('base64') },
        }),
        signal: AbortSignal.timeout(30000),
      }); } finally { await setPresence('paused'); }
      if (!response.ok) {
        return {
          status: response.status >= 500 ? 'uncertain' : 'failed',
          providerStatus: response.status,
          errorCode: 'WAHA_SEND_FAILED',
          errorMessage: `WAHA returned HTTP ${response.status}`,
        };
      }
      const message = await response.json() as { id?: string | { _serialized?: string } };
      const waMessageId = typeof message.id === 'string' ? message.id : message.id?._serialized;
      return waMessageId
        ? { status: 'submitted', waMessageId, providerStatus: response.status }
        : { status: 'uncertain', providerStatus: response.status, errorCode: 'WAHA_MESSAGE_ID_MISSING' };
    } catch {
      return { status: 'uncertain', errorCode: 'WAHA_NETWORK_UNCERTAIN', errorMessage: 'WAHA request outcome is unknown' };
    }
  }

  if (!config.phoneNumberId || !config.accessToken) {
    return {
      status: 'failed',
      errorCode: 'WA_NOT_CONFIGURED',
      errorMessage: 'WhatsApp Meta credentials are not configured',
    };
  }

  const version = config.graphApiVersion || 'v21.0';
  const base = `${GRAPH_BASE}/${version}/${config.phoneNumberId}`;
  const auth = { Authorization: `Bearer ${config.accessToken}` };

  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', 'application/pdf');
    form.append(
      'file',
      new Blob([new Uint8Array(input.pdf)], { type: 'application/pdf' }),
      input.filename
    );

    const mediaResponse = await fetch(`${base}/media`, {
      method: 'POST',
      headers: auth,
      body: form,
    });

    if (!mediaResponse.ok) {
      const text = await safeText(mediaResponse);
      return {
        status: mediaResponse.status >= 500 ? 'uncertain' : 'failed',
        providerStatus: mediaResponse.status,
        errorCode: 'WA_MEDIA_UPLOAD_FAILED',
        errorMessage: text.slice(0, 500),
      };
    }

    const mediaJson: any = await mediaResponse.json();
    const mediaId = mediaJson?.id;
    if (!mediaId) {
      return {
        status: 'uncertain',
        errorCode: 'WA_MEDIA_ID_MISSING',
        errorMessage: 'Provider did not return a media id',
      };
    }

    const messageResponse = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: input.to,
        type: 'template',
        template: {
          name: config.templateName,
          language: { code: config.templateLanguage || 'id' },
          components: [
            {
              type: 'header',
              parameters: [
                {
                  type: 'document',
                  document: { id: mediaId, filename: input.filename },
                },
              ],
            },
            {
              type: 'body',
              parameters: input.bodyParameters.map((value) => ({
                type: 'text',
                text: value,
              })),
            },
          ],
        },
      }),
    });

    if (!messageResponse.ok) {
      const text = await safeText(messageResponse);
      return {
        status: messageResponse.status >= 500 ? 'uncertain' : 'failed',
        providerStatus: messageResponse.status,
        errorCode: 'WA_SEND_FAILED',
        errorMessage: text.slice(0, 500),
      };
    }

    const messageJson: any = await messageResponse.json();
    const waMessageId = messageJson?.messages?.[0]?.id;
    if (!waMessageId) {
      // Provider menerima request tetapi tidak memberi ID: status ambigu.
      return {
        status: 'uncertain',
        providerStatus: messageResponse.status,
        errorCode: 'WA_MESSAGE_ID_MISSING',
        errorMessage: 'Provider accepted request without message id',
      };
    }

    return {
      status: 'submitted',
      waMessageId,
      providerStatus: messageResponse.status,
    };
  } catch (err: any) {
    // Timeout/network error setelah request dikirim tidak boleh di-retry buta.
    return {
      status: 'uncertain',
      errorCode: 'WA_NETWORK_UNCERTAIN',
      errorMessage: err?.message ? String(err.message).slice(0, 500) : 'Network error',
    };
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}
