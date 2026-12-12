import { z } from 'zod';
import { emailSchema } from '../auth/auth.schemas.js';

// eslint-disable-next-line no-control-regex -- deliberately matches control characters to reject them.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
// Same, but allows tab and line breaks in multi-line text.
// eslint-disable-next-line no-control-regex -- deliberately matches control characters to reject them.
const MULTILINE_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const ID_PATTERN = /^[1-9]\d{0,19}$/;

const text = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .refine((value) => !CONTROL_CHARS.test(value), {
      message: `${label} contains invalid characters.`,
    });

/** Optional text that the client clears with null or an empty string (both stored as NULL). */
const optionalText = (max, label) =>
  z.union([text(max, label), z.null()]).transform((value) => (value ? value : null));

const nameSchema = text(120, 'Name').pipe(z.string().min(1, 'Enter the business name.'));

const descriptionSchema = z
  .union([
    z
      .string()
      .trim()
      .max(1000, 'Use at most 1000 characters.')
      .refine((value) => !MULTILINE_CONTROL_CHARS.test(value), {
        message: 'Description contains invalid characters.',
      }),
    z.null(),
  ])
  .transform((value) => (value ? value : null));

const phoneSchema = z
  .union([
    z
      .string()
      .trim()
      .max(32, 'Use at most 32 characters.')
      .refine((value) => value === '' || /^\+?[0-9][0-9 ()-]{5,30}$/.test(value), {
        message: 'Enter a valid phone number.',
      }),
    z.null(),
  ])
  .transform((value) => (value ? value : null));

const contactEmailSchema = z
  .union([z.literal(''), emailSchema, z.null()])
  .transform((value) => (value ? value : null));

const profileFields = {
  name: nameSchema,
  category: optionalText(60, 'Category'),
  description: descriptionSchema,
  contactEmail: contactEmailSchema,
  phone: phoneSchema,
};

// Strict objects: owner, role, status, user or business IDs in the body are rejected (400).
// Currency is fixed to BDT until multi-currency money handling exists.
export const createBusinessBody = z.strictObject({
  name: profileFields.name,
  category: profileFields.category.optional(),
  description: profileFields.description.optional(),
  contactEmail: profileFields.contactEmail.optional(),
  phone: profileFields.phone.optional(),
});

export const updateBusinessBody = z
  .strictObject({
    name: profileFields.name.optional(),
    category: profileFields.category.optional(),
    description: profileFields.description.optional(),
    contactEmail: profileFields.contactEmail.optional(),
    phone: profileFields.phone.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

export const businessParams = z.strictObject({
  businessId: z.string().regex(ID_PATTERN, 'Invalid business ID.'),
});

/** A route ID (BIGINT UNSIGNED as a decimal string). */
export const idSchema = z.string().regex(ID_PATTERN, 'Invalid ID.');

/** Roles an owner may grant. Owner is never grantable: ownership transfer is not supported. */
export const grantableRole = z.enum(['manager', 'agent', 'viewer'], {
  error: 'Choose manager, agent or viewer.',
});

export const inviteMemberBody = z.strictObject({
  email: emailSchema,
  role: grantableRole,
});

export const memberParams = z.strictObject({
  businessId: idSchema,
  userId: idSchema,
});

export const invitationParams = z.strictObject({
  businessId: idSchema,
  invitationId: idSchema,
});

export const changeRoleBody = z.strictObject({ role: grantableRole });

export const myInvitationParams = z.strictObject({ invitationId: idSchema });
