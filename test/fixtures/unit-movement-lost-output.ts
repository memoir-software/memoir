/** Test-only interruption AFTER the actual CLI has obtained its committed result.
 * No product hook, transaction injection, or claim of arbitrary power-loss recovery. */
process.stdout.write=(()=>process.kill(process.pid,'SIGKILL')) as typeof process.stdout.write;
