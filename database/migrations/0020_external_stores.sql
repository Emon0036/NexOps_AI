-- E06. Inbound only. DDL auto-commits. For a partial migration with no imports,
-- drop newly created tables in reverse order, then rerun. Never drop live mappings:
-- restore the pre-migration backup or complete missing statements before recovery.
CREATE TABLE external_connections (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 business_id BIGINT UNSIGNED NOT NULL,
 provider ENUM('custom','woo') NOT NULL,
 origin VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
 public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 credentials TEXT NULL,
 key_hash BINARY(32) NULL,
 enabled BOOLEAN NOT NULL DEFAULT TRUE,
 revision INT UNSIGNED NOT NULL DEFAULT 1,
 last_sync DATETIME(3) NULL,
 PRIMARY KEY(id),
 UNIQUE KEY uq_external_business (business_id,id),
 UNIQUE KEY uq_external_origin (origin),
 UNIQUE KEY uq_external_provider (business_id,provider),
 UNIQUE KEY uq_external_public (public_id),
 CONSTRAINT fk_external_business FOREIGN KEY(business_id) REFERENCES businesses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE external_mappings (
 business_id BIGINT UNSIGNED NOT NULL,
 connection_id BIGINT UNSIGNED NOT NULL,
 remote_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 sku VARCHAR(80) NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(connection_id,remote_id),
 UNIQUE KEY uq_external_product (connection_id,product_id),
 UNIQUE KEY uq_external_sku (connection_id,sku),
 CONSTRAINT fk_external_mapping_connection FOREIGN KEY(business_id,connection_id) REFERENCES external_connections(business_id,id),
 CONSTRAINT fk_external_mapping_product FOREIGN KEY(business_id,product_id) REFERENCES products(business_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE external_events (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 business_id BIGINT UNSIGNED NOT NULL,
 connection_id BIGINT UNSIGNED NOT NULL,
 remote_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 version DATETIME(3) NOT NULL,
 digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 payload MEDIUMTEXT NULL,
 state ENUM('queued','done','ignored','failed','review') NOT NULL DEFAULT 'queued',
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 failure VARCHAR(48) NULL,
 due DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(id),
 UNIQUE KEY uq_external_event (connection_id,digest),
 KEY ix_external_ready(state,due,id),
 KEY ix_external_history(connection_id,remote_id,version),
 CONSTRAINT fk_external_event_connection FOREIGN KEY(business_id,connection_id) REFERENCES external_connections(business_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE external_orders (
 business_id BIGINT UNSIGNED NOT NULL,
 connection_id BIGINT UNSIGNED NOT NULL,
 remote_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 order_id BIGINT UNSIGNED NULL,
 version DATETIME(3) NOT NULL,
 remote_status VARCHAR(30) NOT NULL,
 snapshot_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 PRIMARY KEY(connection_id,remote_id),
 UNIQUE KEY uq_external_order(order_id),
 CONSTRAINT fk_external_order_connection FOREIGN KEY(business_id,connection_id) REFERENCES external_connections(business_id,id),
 CONSTRAINT fk_external_order_local FOREIGN KEY(order_id) REFERENCES orders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
