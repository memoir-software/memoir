import {createLocalUnit} from '../../src/unit-creation.ts';
import {fixtureTeaching} from '../helpers.ts';
const [directory,stage]=process.argv.slice(2);
createLocalUnit(directory,'workshop',{name:'Fictional interrupted workshop',account:'Fictional interrupted owner',endpoint:'http://127.0.0.1:9/v1/commands'},
  {systemPages:fixtureTeaching,at:current=>{if(current===stage)process.kill(process.pid,'SIGKILL');}});
