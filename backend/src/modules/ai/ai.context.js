import * as repo from './ai.repository.js';

/** Hard bounds on what one request can send to the provider. */
export const CONTEXT_LIMITS = Object.freeze({
  knowledgeEntries: 40,
  knowledgeChars: 8000,
  productCandidates: 300,
  products: 25,
  messages: 12,
  messageChars: 600,
  testMessageChars: 1000,
  // Owner inventory assistant: totals cover every product; item lists are bounded.
  questionChars: 500,
  alertProducts: 30,
  assistantProducts: 60,
  categories: 30,
  movements: 15,
  movementDays: 30,
  movementReasonChars: 80,
});

function clip(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** Lowercased word tokens, Bangla script included; very short tokens carry no signal. */
function tokens(text) {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token.length >= 3),
  );
}

function availability(product) {
  const stock = Number(product.stock_qty);
  if (stock <= 0) return 'out_of_stock';
  if (stock <= Number(product.low_stock_at)) return 'low_stock';
  return 'in_stock';
}

/**
 * Ranks products by word overlap with the conversation, so the most relevant current prices and
 * stock levels fit in the bounded context. Products that match nothing fill remaining slots.
 */
function selectProducts(products, conversationText) {
  const words = tokens(conversationText);
  return products
    .map((product, index) => {
      const own = tokens(`${product.name} ${product.sku} ${product.category ?? ''}`);
      let score = 0;
      for (const word of own) if (words.has(word)) score += 1;
      return { product, score, index };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, CONTEXT_LIMITS.products)
    .map(({ product }) => product);
}

function selectKnowledge(entries) {
  const selected = [];
  let total = 0;
  for (const entry of entries) {
    const size = entry.title.length + entry.body.length;
    if (total + size > CONTEXT_LIMITS.knowledgeChars) break;
    total += size;
    selected.push(entry);
  }
  return selected;
}

/**
 * Builds the context for one business only. Every query is scoped by the verified businessId;
 * the conversation must belong to it. Customer names, contact IDs, emails, phones, costs and
 * channel credentials are never included.
 * @param {import('mysql2/promise').Pool} db
 * @param {string} businessId
 * @param {{ conversationId?: string, testMessage?: string }} source
 * @returns {Promise<{ context: object, refs: Map<string, { type: string, id: string, label: string }> } | null>}
 */
export async function buildContext(db, businessId, { conversationId, testMessage }) {
  const business = await repo.businessProfile(db, businessId);
  if (!business) return null;

  let conversation;
  if (conversationId) {
    if (!(await repo.conversationExists(db, businessId, conversationId))) return null;
    const messages = await repo.recentMessages(
      db,
      businessId,
      conversationId,
      CONTEXT_LIMITS.messages,
    );
    conversation = messages.map((message) => ({
      from: message.direction === 'inbound' ? 'customer' : 'business',
      text: clip(message.message_text, CONTEXT_LIMITS.messageChars),
    }));
  } else {
    conversation = [{ from: 'customer', text: clip(testMessage, CONTEXT_LIMITS.testMessageChars) }];
  }

  const [knowledgeRows, productRows] = await Promise.all([
    repo.activeKnowledge(db, businessId, CONTEXT_LIMITS.knowledgeEntries),
    repo.activeProducts(db, businessId, CONTEXT_LIMITS.productCandidates),
  ]);
  const conversationText = conversation.map((message) => message.text).join(' ');
  const refs = new Map();

  const knowledge = selectKnowledge(knowledgeRows).map((entry) => {
    const ref = `${entry.kind}:${entry.id}`;
    refs.set(ref, { type: entry.kind, id: String(entry.id), label: entry.title });
    return { ref, type: entry.kind, title: entry.title, text: entry.body };
  });
  const products = selectProducts(productRows, conversationText).map((product) => {
    const ref = `product:${product.id}`;
    refs.set(ref, { type: 'product', id: String(product.id), label: product.name });
    return {
      ref,
      name: product.name,
      sku: product.sku,
      category: product.category ?? undefined,
      price: `${product.price} ${business.currency}`,
      stock: Number(product.stock_qty),
      availability: availability(product),
    };
  });

  return {
    context: {
      business: { name: business.name, currency: business.currency },
      knowledge,
      products,
      conversation,
    },
    refs,
  };
}

function inventoryItem(product, currency, refs) {
  const ref = `product:${product.id}`;
  refs.set(ref, { type: 'product', id: String(product.id), label: product.name });
  return {
    ref,
    name: product.name,
    sku: product.sku,
    category: product.category ?? undefined,
    price: `${product.price} ${currency}`,
    stock: Number(product.stock_qty),
    lowStockLevel: Number(product.low_stock_at),
    availability: availability(product),
  };
}

/**
 * Inventory facts for the owner's question, from one business only. Totals and category counts
 * are computed in SQL over all active products, so the model never has to add them up. Item
 * lists are bounded: every alert product (up to a cap), then the products most related to the
 * question. Costs, customers, orders and finance are not included.
 * @param {import('mysql2/promise').Pool} db
 * @param {string} businessId
 * @param {string} question
 */
export async function buildInventoryContext(db, businessId, question) {
  const business = await repo.businessProfile(db, businessId);
  if (!business) return null;
  const [totals, categories, alertRows, productRows, movementRows] = await Promise.all([
    repo.inventoryTotals(db, businessId),
    repo.inventoryByCategory(db, businessId, CONTEXT_LIMITS.categories),
    repo.inventoryAlertProducts(db, businessId, CONTEXT_LIMITS.alertProducts),
    repo.activeProducts(db, businessId, CONTEXT_LIMITS.productCandidates),
    repo.recentStockMovements(
      db,
      businessId,
      CONTEXT_LIMITS.movements,
      CONTEXT_LIMITS.movementDays,
    ),
  ]);
  const refs = new Map();
  const alertIds = new Set(alertRows.map((row) => String(row.id)));
  const related = selectProducts(
    productRows.filter((row) => !alertIds.has(String(row.id))),
    question,
  ).slice(0, Math.max(0, CONTEXT_LIMITS.assistantProducts - alertRows.length));

  return {
    context: {
      business: { name: business.name, currency: business.currency },
      totals: {
        activeProducts: Number(totals.products),
        unitsInStock: Number(totals.units),
        outOfStockProducts: Number(totals.out_of_stock),
        lowStockProducts: Number(totals.low_stock),
        productsListedBelow: alertRows.length + related.length,
      },
      categories: categories.map((row) => ({
        category: row.category || 'Uncategorised',
        products: Number(row.products),
        units: Number(row.units),
      })),
      alerts: alertRows.map((row) => inventoryItem(row, business.currency, refs)),
      products: related.map((row) => inventoryItem(row, business.currency, refs)),
      recentStockChanges: movementRows.map((row) => ({
        product: row.name,
        change: Number(row.delta_qty),
        date: row.created_at.toISOString().slice(0, 10),
        note: clip(row.reason, CONTEXT_LIMITS.movementReasonChars),
      })),
      question: clip(question, CONTEXT_LIMITS.questionChars),
    },
    refs,
  };
}
