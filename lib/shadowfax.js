
function getShadowfaxConfig() {
  const environment = process.env.SHADOWFAX_ENV || 'staging';

  if (!['staging', 'production'].includes(environment)) {
    throw new Error('Invalid SHADOWFAX_ENV. Use staging or production.');
  }

  const baseUrl = (
    process.env.SHADOWFAX_BASE_URL ||
    (environment === 'production'
      ? 'https://dale.shadowfax.in/api'
      : 'https://dale.staging.shadowfax.in/api')
  ).replace(/\/+$/, '');

  const token =
    environment === 'production'
      ? process.env.SHADOWFAX_PRODUCTION_TOKEN
      : process.env.SHADOWFAX_TEST_TOKEN;

  if (!token) {
    throw new Error(`Shadowfax ${environment} token is not configured`);
  }

  return { baseUrl, token };
}

export async function createShadowfaxForwardOrder(payload) {
  const { baseUrl, token } = getShadowfaxConfig();
  console.log('[Shadowfax config]', {
  baseUrl,
  tokenPresent: Boolean(token),
  tokenLength: token?.length || 0,
  environment: process.env.SHADOWFAX_ENV,
});

  const response = await fetch(`${baseUrl}/v3/clients/orders/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  const result = await response.json().catch(() => null);

  if (!response.ok || result?.message !== 'Success') {
    const details =
      typeof result?.errors === 'string'
        ? result.errors
        : JSON.stringify(result?.errors || result || 'Unknown error');

    throw new Error(`Shadowfax shipment creation failed: ${details}`);
  }

  if (!result.data?.awb_number) {
    throw new Error('Shadowfax returned success without an AWB number.');
  }

  return result.data;
}
