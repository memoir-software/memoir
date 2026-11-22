import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { connectChatGPT, listModels } from './chatgpt-auth.ts';

const [action, directory, ...options] = process.argv.slice(2);
const manualBrowser = action === 'login' && options.length === 1 && options[0] === '--manual-browser';
try {
  if (!directory || directory.startsWith('--') || !['login', 'models'].includes(action) ||
      (options.length && !manualBrowser)) {
    throw new Error('Usage: node src/connect.ts login PRIVATE_STATE_DIRECTORY [--manual-browser]\n' +
      '       node src/connect.ts models PRIVATE_STATE_DIRECTORY');
  }
  if (action === 'login') {
    const result = await connectChatGPT(resolve(directory), (url, loopbackPort) => {
      console.log('Continue with ChatGPT in your browser within 15 minutes. Keep this helper running. This connects Memoir; it does not run a model test.');
      let signInURLShown = false;
      const showSignInURL = () => {
        if (signInURLShown) return;
        signInURLShown = true;
        console.log(`Open this sign-in URL locally: ${url}`);
      };
      if (manualBrowser) {
        console.log(`Callback port: ${loopbackPort}`);
        console.log('Keep the sign-in URL private.');
        showSignInURL();
        return;
      }
      const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' });
      child.once('error', showSignInURL);
      child.once('exit', code => {
        if (code !== 0) showSignInURL();
      });
    });
    console.log(JSON.stringify(result));
  } else {
    console.log(JSON.stringify(await listModels(resolve(directory)), null, 2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'ChatGPT connection failed.');
  process.exitCode = 1;
}
