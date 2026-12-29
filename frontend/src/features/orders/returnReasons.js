/** Why items came back. Values match the API; the copilot groups returns by them. */
export const RETURN_REASONS = [
  ['damaged', 'Damaged or faulty'],
  ['wrong_item', 'Wrong item sent'],
  ['size_or_fit', 'Size or fit'],
  ['not_as_described', 'Not as described'],
  ['changed_mind', 'Changed their mind'],
  ['undeliverable', 'Could not be delivered'],
  ['other', 'Something else'],
];
export const RETURN_REASON_LABEL = Object.fromEntries(RETURN_REASONS);
