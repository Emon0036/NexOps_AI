import { ImageOff } from 'lucide-react';

/** Image area shared by cards, the gallery and the cart; a calm placeholder when there is no photo. */
export function ProductImage({
  image,
  alt = '',
  className = '',
  imgClassName = '',
  eager = false,
}) {
  return (
    <div className={`s-frame ${className}`}>
      {image ? (
        <img
          src={image.url}
          alt={alt}
          width={image.width}
          height={image.height}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className={imgClassName}
        />
      ) : (
        <div className="s-muted grid h-full w-full place-items-center" aria-hidden="true">
          <ImageOff size={22} strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}
