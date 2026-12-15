// Runs one real Edge Function with every Paystack call redirected to the local stand-in.
const realFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  return url.startsWith('https://api.paystack.co')
    ? realFetch(url.replace('https://api.paystack.co', 'http://127.0.0.1:54321/paystack-stub'), init)
    : realFetch(input, init);
};
const realServe = Deno.serve;
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Deno as any).serve = (handler: Deno.ServeHandler) => realServe({ port: Number(Deno.env.get('PORT')), hostname: '127.0.0.1' }, handler);
await import(`../../supabase/functions/${Deno.args[0]}/index.ts`);
