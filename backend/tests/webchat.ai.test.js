import { describe, expect, it } from 'vitest';
import {
  hasBangla,
  mentionedAmounts,
  orderQuestion,
  parseStoreReply,
  priceCeiling,
  redactForProvider,
  selectProducts,
} from '../src/modules/webchat/webchat.ai.js';

const product = (slug, name, price, extra = {}) => ({
  slug,
  name,
  category: null,
  description: null,
  price,
  in_stock: 1,
  ...extra,
});

function built(overrides = {}) {
  const rows = [
    product('soft-attar', 'হালকা সুগন্ধি আতর', '1850.00'),
    product('oud-gift', 'Oud gift box', '4200.00', { in_stock: 0 }),
  ];
  const refs = new Map(
    rows.map((row) => [`product:${row.slug}`, { type: 'product', id: row.slug, label: row.name }]),
  );
  return {
    refs,
    productBySlug: new Map(rows.map((row) => [row.slug, row])),
    allowedAmounts: new Set([1850, 4200, 60, 2000]),
    latest: 'ok',
    ...overrides,
  };
}

const answer = (body) => JSON.stringify({ needsHuman: false, reason: '', sources: [], ...body });

describe('storefront assistant helpers', () => {
  it('reads a price ceiling in English, Bangla and Bangla digits', () => {
    expect(priceCeiling('৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?')).toBe(2000);
    expect(priceCeiling('anything under 1,500 tk?')).toBe(1500);
    expect(priceCeiling('2000 takar moddhe')).toBe(2000);
    expect(priceCeiling('৫০০ টাকার নিচে')).toBe(500);
    expect(priceCeiling('৫০০ টাকা এর নিচে')).toBe(500);
    expect(priceCeiling('show me attar')).toBeNull();
  });

  it('removes e-mail addresses and phone numbers before text reaches the provider', () => {
    expect(redactForProvider('call 01712-345678 or me@example.com, size 42, ৳1850')).toBe(
      'call [number] or [email], size 42, ৳1850',
    );
    expect(redactForProvider('০১৭১২৩৪৫৬৭৮')).toBe('[number]');
  });

  it('ranks matching products, keeps the page product first and honours the ceiling', () => {
    const rows = [
      product('oud-gift', 'Oud gift box', '4200.00'),
      product('soft-attar', 'হালকা সুগন্ধি আতর', '1850.00'),
      product('candle', 'Soy candle', '900.00'),
    ];
    const picked = selectProducts(rows, {
      latest: 'হালকা সুগন্ধির কী আছে?',
      earlier: '',
      ceiling: 2000,
      pinned: [],
    });
    expect(picked.map((row) => row.slug)).toEqual(['soft-attar']);
    const none = selectProducts(rows, { latest: 'leather', earlier: '', ceiling: 500, pinned: [] });
    expect(none).toEqual([]);
    const pinned = selectProducts(rows, {
      latest: 'tell me more',
      earlier: '',
      ceiling: null,
      pinned: ['candle'],
    });
    expect(pinned.map((row) => row.slug)).toEqual(['candle']);
  });

  it('keeps only listed products and a requested, in-stock cart proposal', () => {
    const result = parseStoreReply(
      answer({
        reply: 'হালকা সুগন্ধি আতর ৳১,৮৫০। See https://evil.example/x',
        products: ['product:soft-attar', 'product:private-thing', 'product:soft-attar'],
        addToCart: { ref: 'product:soft-attar', quantity: 2 },
      }),
      built({ latest: 'Please add the attar to my cart' }),
      [],
    );
    expect(result.products).toEqual(['soft-attar']);
    expect(result.cartProposal).toEqual({ slug: 'soft-attar', quantity: 2 });
    expect(result.reply).not.toMatch(/https?:/);
    expect(result.needsHuman).toBe(false);
  });

  it('drops cart proposals nobody asked for, out of stock or with a bad quantity', () => {
    const cases = [
      [{ ref: 'product:soft-attar', quantity: 1 }, 'what is this made of?'],
      [{ ref: 'product:oud-gift', quantity: 1 }, 'add the oud box'],
      [{ ref: 'product:soft-attar', quantity: 50 }, 'add attar'],
      [{ ref: 'product:unlisted', quantity: 1 }, 'add it'],
    ];
    for (const [addToCart, latest] of cases) {
      const result = parseStoreReply(
        answer({ reply: 'Sure.', products: [], addToCart }),
        built({ latest }),
        [],
      );
      expect(result.cartProposal, latest).toBeNull();
    }
  });

  it('replaces replies that state prices the store does not have', () => {
    expect(mentionedAmounts('দাম ৳১,৮৫০ আর ডেলিভারি 60 টাকা, total Tk 1910')).toEqual([
      1850, 60, 1910,
    ]);
    const english = parseStoreReply(
      answer({ reply: 'It is only Tk 999 today!', products: ['product:soft-attar'] }),
      built({ latest: 'price?' }),
      [],
    );
    expect(english.reply).toMatch(/prices on the product cards are current/);
    expect(english.needsHuman).toBe(true);
    expect(english.products).toEqual(['soft-attar']);
    const bangla = parseStoreReply(
      answer({ reply: 'মাত্র ৯৯৯ টাকা!' }),
      built({ latest: 'দাম কত?' }),
      [],
    );
    expect(bangla.reply).toMatch(/কার্ডে দেখানো দামই বর্তমান দাম/);
  });

  it('withholds credentials and rejects answers that are not the agreed JSON', () => {
    const leaked = parseStoreReply(
      answer({ reply: 'key gsk_abcdefghijklmnop' }),
      built({ latest: 'hi' }),
      [],
    );
    expect(leaked.reply).not.toMatch(/gsk_/);
    expect(leaked.needsHuman).toBe(true);
    expect(() => parseStoreReply('not json', built(), [])).toThrow();
  });
});

describe('hasBangla', () => {
  it('answers in Bangla for Bengali words, not for a taka sign or Bengali digits', () => {
    expect(hasBangla('হালকা সুগন্ধি আছে?')).toBe(true);
    expect(hasBangla('A light fragrance under ৳2,000?')).toBe(false);
    expect(hasBangla('price ৳১,৮৫০')).toBe(false);
  });
});

describe('orderQuestion', () => {
  it('recognizes questions about a placed order in English, Bangla and Banglish', () => {
    for (const text of [
      'where is my order?',
      'When will my order arrive?',
      'cancel my last order',
      'আমার অর্ডার কোথায়?',
      'amar order kothay',
    ]) {
      expect(orderQuestion(text), text).toEqual({ numbers: [] });
    }
    expect(orderQuestion('nx-ab12cd34ef56ab78 status')).toEqual({
      numbers: ['NX-AB12CD34EF56AB78'],
    });
  });

  it('leaves buying, delivery and policy questions to the assistant', () => {
    for (const text of [
      'I want to order this',
      'How long does delivery take?',
      'Can I return my order within 7 days?',
      'if I order today when does my order come',
      'অর্ডার করলে কবে পাব?',
      'আতর অর্ডার দিতে চাই',
    ]) {
      expect(orderQuestion(text), text).toBeNull();
    }
  });
});
