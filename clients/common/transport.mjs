import { accountResponse, forgetPin } from "../../src/account-http.ts";
export { accountResponse };

export class Upstream extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
// The account's command contract, fetched once per connection and refetched
// once when the server reports a mismatch (for example after an update).
const contracts = new WeakMap();
async function commandSurface(account, body, fetchImpl, signal) {
  const upstream = await accountResponse(account, body, fetchImpl, signal);
  const text = await readBounded(upstream.body, 4 * 1024 * 1024);
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    answer = null;
  }
  if (upstream.ok && answer && "result" in answer) return answer.result;
  const code = typeof answer?.error === "string" ? answer.error : "";
  if (upstream.status === 401 || code === "unauthorized" || code === "delegated_denied")
    throw new Upstream(401, "unauthorized");
  throw new Upstream(upstream.status, code || "upstream_unavailable");
}
export async function accountCommand(account, command, args, fetchImpl, signal) {
  for (let attempt = 0; ; attempt++) {
    let contract = attempt ? undefined : contracts.get(account);
    if (!contract) {
      contract = await commandSurface(account, { operation: "contract" }, fetchImpl, signal);
      if (!contract || typeof contract.api !== "string") throw Error("invalid_response");
      contracts.set(account, contract);
    }
    try {
      const packet = await commandSurface(
        account,
        {
          operation: "command",
          contract: { api: contract.api, teaching: contract.teaching, version: contract.version },
          alias: "memoir",
          input: { command, arguments: args },
        },
        fetchImpl,
        signal,
      );
      return packet?.result;
    } catch (error) {
      if (error.code !== "contract_mismatch" || attempt) throw error;
      // The server behind the address changed: an account that names its memoir is held to that name again.
      forgetPin(account);
    }
  }
}
export async function readBounded(stream, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw Error("response_too_large");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}
