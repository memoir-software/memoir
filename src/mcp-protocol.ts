/** What the Memoir MCP client tells MCP hosts (#295, D-530 to D-532). The
 * server itself speaks only `/v1/commands`; these belong to its MCP client. */
export const mcpPath='/v1/mcp';
export const protocols=['2024-11-05','2025-03-26','2025-06-18','2025-11-25'];
export const contextBinding='Memoir: before anything else in this context, call the memoir tool with {"command":"startup"}, pass the context ID it returns on every later call, and follow the pages it returns. Every helper or fresh context calls startup itself.';
/** What an OAuth connector host receives instead: one sentence (decided
 * 2026-10-21). Hosts that defer tool definitions, such as Claude Code, show
 * the model only this text until it loads the tool, so it carries "whatever
 * the topic" (#934). Test mode is announced by startup's system pages, not
 * here. */
export const connectorBinding='Memoir is your long-term memory: at the start of every conversation, whatever the topic, call its startup command before anything else.';
/** Origins of hosts whose connector backends might stamp one. A rebinding page
 * carries its own origin, never these, and gets no CORS answer to read. */
export const hostOrigins=new Set(['https://chatgpt.com','https://claude.ai','https://claude.com']);
