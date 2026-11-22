/** Shared endpoint syntax; no credential transport or configuration loading. */
export function commandEndpoint(endpoint:string){
  const u=new URL(endpoint);
  if(u.username||u.password||u.hash||u.search||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(u.hostname)))throw Error('invalid_backend_configuration');
  return endpoint;
}
/** Whether a public command address names a server's `/v1/commands`. A
 * reverse proxy may publish it under a path prefix, such as
 * `/m/workshop/v1/commands`; the server itself serves `/v1/commands`. */
export function commandsPath(endpoint:string){
  return /^(?:\/[A-Za-z0-9._~-]+)*\/v1\/commands$/.test(new URL(endpoint).pathname);
}
