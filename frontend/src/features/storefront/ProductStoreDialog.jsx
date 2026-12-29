import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';
import { AssignmentFields } from './AssignmentFields.jsx';
import { UploadButton } from './ImageUpload.jsx';
import { updateStoreProduct } from './storefrontApi.js';

const MAX_IMAGES = 8;

/**
 * Edits a product's store details: address, photos, brand and category, its variant group,
 * collections and Page promotion. Visibility is switched from the table.
 */
export function ProductStoreDialog({ businessId, product, catalog, onClose, onSaved }) {
  const [slug, setSlug] = useState(product.slug ?? '');
  const [brand, setBrand] = useState(product.brand ?? '');
  const [category, setCategory] = useState(product.category ?? '');
  const [familyId, setFamilyId] = useState(product.variant?.familyId ?? '');
  const [options, setOptions] = useState(product.variant?.options ?? {});
  const [assigned, setAssigned] = useState({
    collectionIds: product.collectionIds ?? [],
    pageLinkIds: product.pageLinkIds ?? [],
  });
  const family = catalog.families.find((f) => f.id === familyId);
  const [images, setImages] = useState(product.images.map((i) => ({ ...i, alt: i.alt ?? '' })));
  const [uploadError, setUploadError] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  const move = (index, delta) =>
    setImages((list) => {
      const next = [...list];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });

  async function save() {
    setPending(true);
    setErrors({});
    setFormError('');
    try {
      const body = {
        images: images.map((i) => ({ mediaId: i.mediaId, alt: i.alt })),
        brand: brand.trim() || null,
        category: category.trim() || null,
        variant: family
          ? {
              familyId,
              options: Object.fromEntries(
                family.optionNames.map((name) => [name, (options[name] ?? '').trim()]),
              ),
            }
          : null,
        ...assigned,
      };
      if (slug.trim() && slug.trim() !== product.slug) body.slug = slug.trim();
      const { product: saved } = await updateStoreProduct(businessId, product.id, body);
      onSaved(saved);
    } catch (error) {
      const { message, fields } = describeAuthError(error);
      setErrors(fields);
      setFormError(message);
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={product.name}
      desc={`SKU ${product.sku}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={pending} onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {formError && <FormAlert message={formError} />}
        <Field
          label="Product address"
          optional
          error={errors.slug}
          hint={
            slug
              ? `…/products/${slug}`
              : 'Created from the product name when you add it to the store.'
          }
        >
          {(ids) => (
            <Input
              {...ids}
              maxLength={160}
              autoCapitalize="none"
              spellCheck={false}
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand" optional error={errors.brand}>
            {(ids) => (
              <Input
                {...ids}
                maxLength={80}
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              />
            )}
          </Field>
          <Field label="Category" optional error={errors.category}>
            {(ids) => (
              <Input
                {...ids}
                maxLength={80}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            )}
          </Field>
        </div>

        <section aria-labelledby="product-variant" className="flex flex-col gap-3">
          <div>
            <h3 id="product-variant" className="text-[13.5px] font-bold">
              Variant
            </h3>
            <p className="text-xs text-muted">
              Group sizes, colours or volumes of one product. Each variant keeps its own SKU, price
              and stock.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Variant group" optional error={errors.variant}>
              {(ids) => (
                <Select {...ids} value={familyId} onChange={(e) => setFamilyId(e.target.value)}>
                  <option value="">None (simple product)</option>
                  {catalog.families.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {family?.optionNames.map((name) => (
              <Field key={name} label={name}>
                {(ids) => (
                  <Input
                    {...ids}
                    maxLength={40}
                    value={options[name] ?? ''}
                    onChange={(e) => setOptions((o) => ({ ...o, [name]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
        </section>

        <AssignmentFields
          catalog={catalog}
          collectionIds={assigned.collectionIds}
          pageLinkIds={assigned.pageLinkIds}
          onChange={setAssigned}
        />

        <section aria-labelledby="product-photos" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="product-photos" className="text-[13.5px] font-bold">
                Photos
              </h3>
              <p className="text-xs text-muted">
                The first photo appears in the catalog. Use the same shape for every product.
              </p>
            </div>
            <UploadButton
              businessId={businessId}
              label="Add photo"
              disabled={images.length >= MAX_IMAGES}
              onError={setUploadError}
              onUploaded={(media) =>
                setImages((list) => [
                  ...list,
                  {
                    mediaId: media.id,
                    url: media.url,
                    alt: '',
                    width: media.width,
                    height: media.height,
                  },
                ])
              }
            />
          </div>
          {uploadError && (
            <p role="alert" className="text-xs text-danger">
              {uploadError}
            </p>
          )}
          {errors.images && <p className="text-xs text-danger">{errors.images}</p>}
          {images.length === 0 ? (
            <p className="rounded-ui border border-dashed border-line px-4 py-6 text-center text-[13px] text-muted">
              No photos yet. Customers will see a plain placeholder until you add one.
            </p>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {images.map((image, index) => (
                <li
                  key={image.mediaId}
                  className="flex items-center gap-3 rounded-ui border border-line p-2"
                >
                  <img
                    src={image.url}
                    alt=""
                    width={56}
                    height={56}
                    className="size-14 shrink-0 rounded-md bg-surface-2 object-cover"
                  />
                  <Field
                    label={`Description of photo ${index + 1}`}
                    optional
                    className="min-w-0 flex-1"
                  >
                    {(ids) => (
                      <Input
                        {...ids}
                        maxLength={160}
                        placeholder="What the photo shows"
                        value={image.alt}
                        onChange={(e) =>
                          setImages((list) =>
                            list.map((i, n) => (n === index ? { ...i, alt: e.target.value } : i)),
                          )
                        }
                      />
                    )}
                  </Field>
                  <div className="flex shrink-0 items-center">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move photo ${index + 1} up`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move photo ${index + 1} down`}
                      disabled={index === images.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove photo ${index + 1}`}
                      onClick={() => setImages((list) => list.filter((_, n) => n !== index))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Modal>
  );
}
