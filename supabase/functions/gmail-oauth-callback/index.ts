// Privacyducks Gmail API OAuth callback.
// Reserved and deliberately fail-closed until the state-bound token exchange,
// encrypted token storage, restricted mailbox identity and consent checks are deployed.
// Never log URL parameters (Google authorization codes or errors).
Deno.serve((request:Request)=>{
  const headers={
    "Content-Type":"text/html; charset=utf-8",
    "Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff",
    "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  };
  if(request.method!=="GET")return new Response("Method not allowed",{status:405,headers});
  const url=new URL(request.url);
  const suppliedAuthResult=url.searchParams.has("code")||url.searchParams.has("error");
  const message=suppliedAuthResult
    ? "The Gmail connector has not been activated. No Gmail authorization was saved."
    : "The Privacyducks Gmail OAuth callback is reserved. Gmail connection setup is not yet active.";
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacyducks Gmail Connector</title></head><body style="font:16px system-ui,sans-serif;max-width:640px;margin:72px auto;padding:0 24px"><h1>Privacyducks Gmail Connector</h1><p>'+message+'</p></body></html>';
  return new Response(html,{status:suppliedAuthResult?503:200,headers});
});
