import {openUnitEngine} from '../src/unit-engine.ts';
import {fixtureScribe,attachFixtureResources} from './helpers.ts';
const [directory,hostPath,memoir,original,key]=process.argv.slice(2);const e=openUnitEngine(directory);attachFixtureResources(e,hostPath);
try{console.log(JSON.stringify(fixtureScribe(e,memoir,{assignment:'Investigate the same fictional report.',batch:original},key)));}
catch(error){console.log(JSON.stringify({error:(error as any).code}));}finally{e.close();}
