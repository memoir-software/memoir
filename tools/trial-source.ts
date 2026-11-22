/** Identify reproducible trial code without copying a checkout into evidence. */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function recordTrialSource(directory:string,driver:URL) {
  const root=new URL('../',import.meta.url);
  const hash=(url:URL)=>createHash('sha256').update(readFileSync(url)).digest('hex');
  const identity={
    commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    status:execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim(),
    lockSha256:hash(new URL('../package-lock.json',import.meta.url)),
    driverSha256:hash(driver),
  };
  writeFileSync(join(directory,'source-identity.json'),JSON.stringify(identity,null,2)+'\n',{mode:0o600});
  return identity;
}
