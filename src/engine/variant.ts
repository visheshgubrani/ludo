import { TRUTH_OR_DARE_VARIANT_ID, truthOrDareVariant } from './truth-or-dare';
import type { VariantRules } from './types';

export interface VariantMeta {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
}

export const classicVariant: VariantRules = {
  id: 'classic',
  afterMove: () => null,
};

export const SUPPORTED_VARIANTS: readonly VariantMeta[] = [
  {
    id: 'classic',
    name: 'Classic',
    shortName: 'Classic',
    description: 'Traditional Ludo rules with no capture prompts.',
  },
  {
    id: TRUTH_OR_DARE_VARIANT_ID,
    name: 'Truth or Dare',
    shortName: 'Truth/Dare',
    description: 'Captured players draw a party-safe Truth or Dare challenge.',
  },
];

const VARIANT_RULES_BY_ID: Readonly<Record<string, VariantRules>> = {
  classic: classicVariant,
  [TRUTH_OR_DARE_VARIANT_ID]: truthOrDareVariant,
};

export function getVariantRules(variantId: string): VariantRules | null {
  return Object.prototype.hasOwnProperty.call(VARIANT_RULES_BY_ID, variantId)
    ? VARIANT_RULES_BY_ID[variantId]
    : null;
}

export function getVariantMeta(variantId: string): VariantMeta | null {
  return SUPPORTED_VARIANTS.find((variant) => variant.id === variantId) ?? null;
}
