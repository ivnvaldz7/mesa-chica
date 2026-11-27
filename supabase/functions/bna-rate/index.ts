const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Método no permitido.' }), {
      status: 405,
      headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const response = await fetch('https://www.bna.com.ar/Personas', {
      headers: { 'user-agent': 'MesaChica/1.0 (referencia de cotizacion)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`BNA respondió ${response.status}`);
    const html = await response.text();
    const sectionStart = html.indexOf('id="divisas"');
    if (sectionStart < 0) throw new Error('No encontramos la tabla de cotización de divisas.');
    const section = html.slice(sectionStart, sectionStart + 12000);
    const dateText = section.match(/class="fechaCot"[^>]*>([^<]+)</i)?.[1]?.trim();
    const date = dateText?.split('/').reverse().join('-');
    const row = section.match(/<td[^>]*class="tit"[^>]*>\s*Dolar U\.S\.A\s*<\/td>\s*<td[^>]*>\s*([0-9.,]+)\s*<\/td>\s*<td[^>]*>\s*([0-9.,]+)\s*<\/td>/i);
    const sale = Number(row?.[2]?.includes(',') ? row[2].replace(/\./g, '').replace(',', '.') : row?.[2]);
    if (!date || !Number.isFinite(sale) || sale <= 0) throw new Error('No pudimos leer la cotización del dólar vendedor.');
    return new Response(JSON.stringify({ arsPerUsd: sale, date, source: 'Banco de la Nación Argentina · Divisas · vendedor' }), {
      status: 200,
      headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=86400' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'No se pudo actualizar la cotización.' }), {
      status: 502,
      headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
});
