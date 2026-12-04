// Solo para comprobar localmente el código de Edge con tsc. CI usa además deno check real.
declare namespace Deno {
  const env: { get(name: string): string | undefined };
  function resolveDns(hostname: string, type: 'A' | 'AAAA' | 'CNAME'): Promise<string[]>;
  function serve(handler: (request: Request) => Response | Promise<Response>): unknown;
}
