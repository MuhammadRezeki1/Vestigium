-- 9Router is a distinct OpenAI-compatible gateway, not OpenRouter.
ALTER TABLE ai_provider_credentials DROP CONSTRAINT ai_provider_credentials_provider_check;
ALTER TABLE ai_provider_credentials ADD CONSTRAINT ai_provider_credentials_provider_check
  CHECK (provider IN ('9router','openrouter','openai','anthropic','deepseek'));
ALTER TABLE ai_provider_events DROP CONSTRAINT ai_provider_events_provider_check;
ALTER TABLE ai_provider_events ADD CONSTRAINT ai_provider_events_provider_check
  CHECK (provider IN ('9router','openrouter','openai','anthropic','deepseek'));
