/**
 * Published-only reads used by the public store and the theme resolver. Every query is scoped to
 * the selling store; rows carry no order, account or contact data.
 */

export async function publishedReviews(db, businessId, product, limit) {
  const [rows] = await db.execute(
    `SELECT id, rating, author_name, body, owner_response, created_at FROM product_reviews
      WHERE business_id = ? AND source_business_id = ? AND product_id = ? AND status = 'published'
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [businessId, product.source_id, product.id, String(limit)],
  );
  return rows;
}

export async function ratingCounts(db, businessId, product) {
  const [rows] = await db.execute(
    `SELECT rating, COUNT(*) AS total FROM product_reviews
      WHERE business_id = ? AND source_business_id = ? AND product_id = ? AND status = 'published'
      GROUP BY rating`,
    [businessId, product.source_id, product.id],
  );
  return rows;
}

export async function publishedQuestions(db, businessId, product, limit) {
  const [rows] = await db.execute(
    `SELECT id, author_name, question, answer, created_at FROM product_questions
      WHERE business_id = ? AND source_business_id = ? AND product_id = ? AND status = 'published'
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [businessId, product.source_id, product.id, String(limit)],
  );
  return rows;
}

export async function latestReviews(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT r.id, r.rating, r.author_name, r.body, r.created_at, i.product_name
       FROM product_reviews r JOIN order_items i ON i.id = r.order_item_id
      WHERE r.business_id = ? AND r.status = 'published'
      ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export const reviewShape = (row) => ({
  id: String(row.id),
  rating: row.rating,
  name: row.author_name,
  body: row.body,
  response: row.owner_response ?? null,
  date: new Date(row.created_at).toISOString(),
  // Every stored review came from a delivered order line.
  verified: true,
});

/** Which content sections have something published (for navigation). */
export async function publishedContentKinds(db, businessId) {
  const [rows] = await db.execute(
    "SELECT DISTINCT kind FROM store_content WHERE business_id = ? AND status = 'published'",
    [businessId],
  );
  const kinds = new Set(rows.map((r) => r.kind));
  return { about: kinds.has('about'), faq: kinds.has('faq'), journal: kinds.has('journal') };
}
