import { Plugin } from 'vite';
import { rollup } from 'rollup';
import { watch } from 'chokidar';
import { writeFileSync } from 'fs';
import { dirname } from 'path';

import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';

import genLogPrefix from './gen-log-prefix';

type CoreBundleOptions = {
  inputFilePath: string
  outputFilePath: string
  functionName: string
  params: string
}

export const coreBundle = (options: CoreBundleOptions): Plugin => {
  let pending: Promise<void> | undefined

  const runBundle = () => {
    if (!pending) {
      pending = bundle(options).finally(() => {
        pending = undefined
      })
    }
    return pending
  }

  return {
    name: 'core-bundle',
    enforce: 'pre',
    async configResolved() {
      await runBundle();
    },
    async buildStart() {
      await runBundle();
    },
    configureServer(server) {
      const coreDir = dirname(options.inputFilePath)
      const watcher = watch([coreDir, 'src/utils', 'src/types'], {
        persistent: true,
        ignoreInitial: true,
        ignored: [options.outputFilePath, '**/output.js', '**/output.d.ts'],
      });
      watcher.on('change', async () => {
        await runBundle();
        server.ws.send({ type: 'full-reload' });
      });
      server.httpServer?.once('close', () => {
        watcher.close();
      });
    },
  }
}

async function bundle({ inputFilePath, outputFilePath, functionName, params }: CoreBundleOptions) {
  const result = await rollup({
    input: inputFilePath,
    plugins: [
      genLogPrefix("__LOG_PREFIX_FILE_PATH__"),
      resolve(),
      commonjs(),
      typescript({
        compilerOptions: {
          isolatedModules: false,
          preserveConstEnums: false,
        },
      }),
    ],
  });
  try {
    const { output } = await result.generate({
      format: 'es',
      inlineDynamicImports: true,
    });
    const bundledCode = output[0].code;
    const wrappedCode = `export function ${functionName}(${params}) {\n${bundledCode}\n}`

    writeFileSync(outputFilePath, wrappedCode);
  } finally {
    await result.close();
  }
}

export default coreBundle;