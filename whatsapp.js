const phonePattern = /^\+[1-9]\d{7,14}$/;

function whatsappConfig(env = process.env) {
  // Keep outbound WhatsApp calls disabled until the operator explicitly enables them.
  if (env.WHATSAPP_ENABLED !== 'true') return null;
  const { WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_PHONE_NUMBER_ID: sender,
    WHATSAPP_TEMPLATE_NAME: template, WHATSAPP_TEMPLATE_LANGUAGE: language,
    WHATSAPP_GRAPH_VERSION: version, CRON_SECRET: secret } = env;
  const recipients = new Set((env.WHATSAPP_ALLOWED_RECIPIENTS || '').split(',').map(x => x.trim()).filter(x => phonePattern.test(x)));
  if (!token || !/^\d+$/.test(sender || '') || !/^[a-z0-9_]+$/.test(template || '') ||
      !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language || '') || !/^v\d+\.\d+$/.test(version || '') ||
      !secret || secret.length < 16 || !recipients.size) return null;
  return { token, template, language, secret, recipients, endpoint: `https://graph.facebook.com/${version}/${sender}/messages` };
}

async function sendReminder(config, phone, count) {
  const response = await fetch(config.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.slice(1), type: 'template',
      template: { name: config.template, language: { code: config.language },
        components: [{ type: 'body', parameters: [{ type: 'text', text: String(count) }] }] } }),
  });
  return response.ok;
}
module.exports = { whatsappConfig, sendReminder, phonePattern };
