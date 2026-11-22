/** Publications and released teaching append several page revisions atomically. */
export const atomicHistoryReason=(reason:string)=>reason.startsWith('pub_')||reason==='system-release'||reason.startsWith('system-update:')||reason.startsWith('import-baseline:');
