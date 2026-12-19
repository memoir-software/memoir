/** Safe diagnostics at the credential/provider boundary. Never retain a raw
 * provider exception, response, credential path or cause in this error. */
export type ConnectionErrorCode = 'connection_auth_locked' | 'connection_auth_failed' | 'connection_auth_unavailable' |
  'connection_permission_missing' | 'connection_provider_rejected' | 'connection_catalog_failed' |
  'connection_model_unavailable' | 'connection_model_unsupported' | 'connection_endpoint_unsupported';
export class ConnectionError extends Error {
  readonly code:ConnectionErrorCode;
  constructor(code:ConnectionErrorCode){super(code);this.name='ConnectionError';this.code=code;}
}
/** A failed read-only catalog request, before inference or task effects. */
export class CatalogUnavailable extends ConnectionError {
  readonly status:number|null;readonly retryAfterMs:number;
  constructor(status:number|null,retryAfterMs=0){super('connection_catalog_failed');this.status=status;this.retryAfterMs=retryAfterMs;}
}
/** Only the subscription adapter can distinguish a missing GET response
 * or a failed connection before token dispatch from a generic null status. */
export class CatalogOffline extends CatalogUnavailable {
  readonly stage:'models'|'token_connect';
  constructor(stage:CatalogOffline['stage']){super(null);this.stage=stage;}
}
/** A token refresh the identity origin never answered: a transient HTTP
 * status (5xx, gateway 52x) or a trusted network failure, including the
 * identity configuration and signing-key fetches. The saved refresh
 * token stays usable, so this is never a sign-in problem. */
export class AuthUnavailable extends ConnectionError {
  readonly status:number|null;readonly retryAfterMs:number;
  constructor(status:number|null,retryAfterMs=0){super('connection_auth_unavailable');this.status=status;this.retryAfterMs=retryAfterMs;}
}
