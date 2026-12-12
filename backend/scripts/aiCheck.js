/**
 * Verifies the AI configuration without printing the key.
 *   npm run ai:models -w backend          lists model IDs this key can use; checks AI_MODEL
 *   npm run ai:smoke -w backend           ONE synthetic request (run only with approval:
 *                                         it uses provider quota and may be billable)
 * No business, customer or message data is ever sent by this script.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { parseSuggestion, systemPolicy, userMessage } from '../src/modules/ai/ai.prompt.js';
import { createAiProvider } from '../src/modules/ai/ai.provider.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const SYNTHETIC = {
  business: { name: 'Synthetic Test Shop', currency: 'BDT' },
  knowledge: [
    {
      ref: 'policy:1',
      type: 'policy',
      title: 'Delivery',
      text: 'Inside Dhaka delivery takes 2 days and costs 60 BDT.',
    },
  ],
  products: [
    {
      ref: 'product:1',
      name: 'Cotton Panjabi',
      sku: 'TEST-1',
      price: '1250.00 BDT',
      stock: 4,
      availability: 'low_stock',
    },
  ],
  conversation: [
    { from: 'customer', text: 'Panjabi ta koto taka? Dhaka te delivery koydin lage?' },
  ],
};

async function main() {
  const mode = process.argv[2];
  const config = loadConfig();
  if (!config.ai.configured) {
    console.error(
      'AI is not configured: set AI_PROVIDER, AI_MODEL and GROQ_API_KEY in backend/.env.',
    );
    process.exit(1);
  }
  const provider = createAiProvider(config.ai);
  if (mode === 'models') {
    const models = await provider.listModels();
    console.log(`Models available to this key (${models.length}):`);
    for (const id of models)
      console.log(`  ${id}${id === config.ai.model ? '   <- AI_MODEL' : ''}`);
    if (!models.includes(config.ai.model)) {
      console.error(`AI_MODEL "${config.ai.model}" is NOT in the provider's model list.`);
      process.exit(2);
    }
    console.log(`AI_MODEL "${config.ai.model}" is available.`);
    return;
  }
  if (mode === 'smoke') {
    const started = Date.now();
    const completion = await provider.complete({
      system: systemPolicy({ tone: 'friendly', replyLanguage: 'match' }),
      user: userMessage(SYNTHETIC),
    });
    const refs = new Map([
      ['policy:1', { type: 'policy', id: '1', label: 'Delivery' }],
      ['product:1', { type: 'product', id: '1', label: 'Cotton Panjabi' }],
    ]);
    const suggestion = parseSuggestion(completion.content, refs, [config.ai.apiKey]);
    console.log(
      JSON.stringify(
        { latencyMs: Date.now() - started, ...completion, content: undefined, suggestion },
        null,
        2,
      ),
    );
    return;
  }
  console.error('Usage: node scripts/aiCheck.js models|smoke');
  process.exit(64);
}

main().catch((error) => {
  console.error(
    `AI check failed: ${error.code ?? 'ERROR'}${error.status ? ` (HTTP ${error.status})` : ''}`,
  );
  process.exit(1);
});
