const origin = 'https://pg-sandbox.paymaya.com';
export const sandboxWebhook = 'https://prime-maya-webhook.jerome-businessplatform.workers.dev/webhooks/maya/sandbox';
export const paymentEvents = ['PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED', 'PAYMENT_CANCELLED'];

export function sandboxClient(credentials, transport = fetch, product = 'wallet') {
  if (!['checkout', 'wallet'].includes(product)) throw new Error('Unknown Maya product.');
  const webhookPath = product === 'checkout' ? '/checkout/v1/webhooks' : '/payments/v1/webhooks';
  if (!/^pk-[A-Za-z0-9]+$/.test(credentials?.publicKey || '') || !/^sk-[A-Za-z0-9]+$/.test(credentials?.secretKey || '')) throw new Error('Valid Maya key pair required.');
  async function request(method, path, body, secret = true) {
    let response;
    try {
      response = await transport(origin + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Basic ' + btoa((secret ? credentials.secretKey : credentials.publicKey) + ':'), 'Content-Type': 'application/json', Accept: 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw new Error('Maya sandbox request failed; inspect registration before retrying.'); }
    if (!response.ok) {
      let code = '';
      try {
        const body = await response.json();
        if (/^K[0-9]{3}$/.test(body?.code || '')) code = body.code;
      } catch {}
      throw new Error('Maya sandbox rejected request (HTTP ' + response.status + (code ? ', ' + code : '') + ').' + (code === 'K007' ? ' This key lacks the required API scope.' : ''));
    }
    try { return await response.json(); } catch { throw new Error('Maya sandbox returned invalid JSON.'); }
  }
  async function listWebhooks() {
    const rows = await request('GET', webhookPath);
    if (!Array.isArray(rows)) throw new Error('Unexpected Maya webhook list; registration stopped.');
    return rows;
  }
  return {
    listWebhooks,
    async registerWebhooks() {
      const rows = await listWebhooks();
      for (const name of paymentEvents) {
        const existing = rows.filter(row => row.name === name);
        if (existing.some(row => row.callbackUrl !== sandboxWebhook)) throw new Error('An existing ' + name + ' webhook points elsewhere; review it in Maya Manager first.');
      }
      for (const name of paymentEvents) {
        if (!rows.some(row => row.name === name && row.callbackUrl === sandboxWebhook)) {
          await request('POST', webhookPath, { name, callbackUrl: sandboxWebhook });
        }
      }
      const confirmed = await listWebhooks();
      if (!paymentEvents.every(name => confirmed.some(row => row.name === name && row.callbackUrl === sandboxWebhook))) throw new Error('Maya registration verification incomplete.');
      return { registered: true, environment: 'sandbox', events: paymentEvents, callbackUrl: sandboxWebhook };
    },
  };
}
