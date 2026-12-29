-- Commerce 2.2 E02B: promotions, verified reviews, product Q&A, published store content,
-- contact messages and newsletter opt-in. Additive: new tables only.

-- Merchant promotions and coupons. A row without a code applies automatically. Schedules are
-- stored in UTC; time_zone keeps the zone the merchant entered them in. Redemption counters are
-- not here: they are committed with order creation (E03), and until then nothing may be 'active'.
CREATE TABLE promotions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  kind ENUM('fixed', 'percent', 'free_delivery') NOT NULL,
  amount DECIMAL(12,2) UNSIGNED NULL,
  percent DECIMAL(5,2) UNSIGNED NULL,
  max_discount DECIMAL(12,2) UNSIGNED NULL,
  min_spend DECIMAL(12,2) UNSIGNED NULL,
  scope ENUM('store', 'selected') NOT NULL DEFAULT 'store',
  starts_at DATETIME(3) NULL,
  ends_at DATETIME(3) NULL,
  time_zone VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL DEFAULT 'Asia/Dhaka',
  usage_limit INT UNSIGNED NULL,
  per_customer_limit INT UNSIGNED NULL,
  stackable BOOLEAN NOT NULL DEFAULT FALSE,
  priority SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  status ENUM('draft', 'active', 'paused', 'archived') NOT NULL DEFAULT 'draft',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_promotions_business_id (business_id, id),
  UNIQUE KEY uq_promotions_code (business_id, code),
  CONSTRAINT fk_promotions_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT,
  CONSTRAINT ck_promotions_value CHECK (
    (kind = 'fixed' AND amount > 0 AND percent IS NULL)
    OR (kind = 'percent' AND percent > 0 AND percent <= 100 AND amount IS NULL)
    OR (kind = 'free_delivery' AND amount IS NULL AND percent IS NULL)
  ),
  CONSTRAINT ck_promotions_schedule CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- What a 'selected' promotion applies to. A line is eligible if any target matches; it is still
-- discounted once. target_key is a product id, a listing id, a collection id or a category name.
CREATE TABLE promotion_targets (
  promotion_id BIGINT UNSIGNED NOT NULL,
  business_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('product', 'listing', 'category', 'collection') NOT NULL,
  target_key VARCHAR(80) NOT NULL,
  PRIMARY KEY (promotion_id, target_type, target_key),
  CONSTRAINT fk_promotion_targets_promotion FOREIGN KEY (business_id, promotion_id)
    REFERENCES promotions (business_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One review per delivered order line of the selling store. (source_business_id, product_id) is
-- the reviewed SKU, so a review stays with the item even if its store address changes.
CREATE TABLE product_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  source_business_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  author_name VARCHAR(60) NOT NULL,
  body VARCHAR(2000) NOT NULL,
  status ENUM('pending', 'published', 'hidden') NOT NULL DEFAULT 'pending',
  owner_response VARCHAR(1000) NULL,
  responded_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_reviews_order_item (order_item_id),
  UNIQUE KEY uq_product_reviews_business_id (business_id, id),
  KEY ix_product_reviews_product (business_id, source_business_id, product_id, status, created_at),
  KEY ix_product_reviews_queue (business_id, status, created_at),
  CONSTRAINT fk_product_reviews_order FOREIGN KEY (business_id, order_id)
    REFERENCES orders (business_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_product_reviews_item FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE CASCADE,
  CONSTRAINT ck_product_reviews_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Public questions about a product. No contact details are collected.
CREATE TABLE product_questions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  source_business_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  author_name VARCHAR(60) NOT NULL,
  question VARCHAR(500) NOT NULL,
  answer VARCHAR(1000) NULL,
  answered_at DATETIME(3) NULL,
  status ENUM('pending', 'published', 'hidden') NOT NULL DEFAULT 'pending',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_product_questions_product (business_id, source_business_id, product_id, status, created_at),
  KEY ix_product_questions_queue (business_id, status, created_at),
  CONSTRAINT fk_product_questions_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Plain-text pages (such as About), FAQ entries and journal posts. Only 'published' is public.
CREATE TABLE store_content (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('about', 'faq', 'journal') NOT NULL,
  slug VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  position SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  published_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_store_content_slug (business_id, kind, slug),
  KEY ix_store_content_public (business_id, kind, status, position, published_at),
  CONSTRAINT fk_store_content_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Messages from the store's contact form, read by signed-in staff only.
CREATE TABLE contact_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  message VARCHAR(2000) NOT NULL,
  status ENUM('new', 'done') NOT NULL DEFAULT 'new',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_contact_messages_queue (business_id, status, created_at),
  KEY ix_contact_messages_retention (created_at),
  CONSTRAINT fk_contact_messages_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Double opt-in newsletter list. Only hashes of the emailed tokens are stored.
CREATE TABLE newsletter_subscribers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  business_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(254) NOT NULL,
  status ENUM('pending', 'subscribed', 'unsubscribed') NOT NULL DEFAULT 'pending',
  confirm_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  confirm_expires_at DATETIME(3) NULL,
  unsubscribe_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subscribed_at DATETIME(3) NULL,
  unsubscribed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_newsletter_subscribers_email (business_id, email),
  UNIQUE KEY uq_newsletter_subscribers_confirm (confirm_token_hash),
  UNIQUE KEY uq_newsletter_subscribers_unsubscribe (unsubscribe_token_hash),
  CONSTRAINT fk_newsletter_subscribers_business FOREIGN KEY (business_id) REFERENCES businesses (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
