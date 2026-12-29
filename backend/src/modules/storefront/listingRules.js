/**
 * Commerce 2.2 authorization rules, as SQL fragments shared by every query that decides what a
 * selling store may show or a Page may promote. Rights are checked when they are used, not only
 * when they were granted: a grant or Page link stops working as soon as the person who made it
 * is no longer an active owner of both businesses, the source business is closed, the Page is
 * disconnected or the Page verification has expired. Nothing is deleted, so restoring the right
 * restores the listing.
 *
 * The fragments only reference columns of the aliases passed in; they never take user input.
 */

const ownerOf = (businessColumn, userColumn) =>
  `EXISTS (SELECT 1 FROM business_members om
            WHERE om.business_id = ${businessColumn} AND om.user_id = ${userColumn}
              AND om.role = 'owner' AND om.status = 'active')`;

/**
 * A listing of another business's SKU that the store may currently sell (alias `l` for
 * store_listings). Own-SKU listings never pass: their visibility is products.storefront_visible.
 */
export const grantIsEffective = (l = 'l') => `(
  ${l}.source_business_id <> ${l}.store_business_id
  AND ${l}.status = 'active'
  AND ${l}.granted_by_user_id IS NOT NULL
  AND ${ownerOf(`${l}.store_business_id`, `${l}.granted_by_user_id`)}
  AND ${ownerOf(`${l}.source_business_id`, `${l}.granted_by_user_id`)}
  AND EXISTS (SELECT 1 FROM businesses sb WHERE sb.id = ${l}.source_business_id AND sb.status = 'active')
)`;

/** A Page link that may promote the store right now (alias `k` for store_page_links). */
export const linkIsEffective = (k = 'k') => `(
  ${k}.status = 'active'
  AND ${k}.rights_expires_at > CURRENT_TIMESTAMP(3)
  AND EXISTS (SELECT 1 FROM channels lc
               WHERE lc.business_id = ${k}.channel_business_id AND lc.id = ${k}.channel_id
                 AND lc.status = 'connected')
  AND ${ownerOf(`${k}.store_business_id`, `${k}.linked_by_user_id`)}
  AND ${ownerOf(`${k}.channel_business_id`, `${k}.linked_by_user_id`)}
)`;

/** SQL condition: the user is an active owner of the business (both given as columns or ?). */
export const isActiveOwner = ownerOf;
