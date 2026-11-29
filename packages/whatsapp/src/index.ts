export type WhatsAppProvider = 'mock' | 'meta';

export interface WhatsAppConfig {
  provider: WhatsAppProvider;
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  templateLanguage?: string;
  graphApiVersion?: string;
}

export interface SendReportDocumentInput {
  to: string;
  pdf: Buffer;
  filename: string;
  bodyParameters: string[];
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
      to: input.to,
      filename: input.filename,
      waMessageId,
      template: config.templateName,
      bodyParameters: input.bodyParameters,
    });
    return {
      status: 'submitted',
      waMessageId,
      simulated: true,
      providerStatus: 200,
    };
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
