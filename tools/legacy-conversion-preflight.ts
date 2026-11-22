/** Private operator analysis only. No unit installation or live-data authority. */
import {inspectLegacyConversion,verifyLegacyConversionManifest} from '../src/legacy-conversion.ts';
const [operation,snapshot,manifest,...extra]=process.argv.slice(2);
if(!['inspect','verify'].includes(operation)||!snapshot||!manifest||extra.length){
  process.stderr.write('Usage: node tools/legacy-conversion-preflight.ts inspect|verify PRIVATE_SNAPSHOT.sqlite PRIVATE_MANIFEST.sqlite\n');process.exitCode=2;
}else try{
  process.stdout.write(JSON.stringify(operation==='inspect'?inspectLegacyConversion(snapshot,manifest):verifyLegacyConversionManifest(snapshot,manifest),null,2)+'\n');
}catch(error){
  const code=error&&typeof error==='object'&&'code' in error?String(error.code):'legacy_conversion_failed';
  process.stderr.write(code+'\n');process.exitCode=1;
}
