import { apiClient } from "./client.js";
import type { ApiResponse } from "../types/index.js";

// PayLivery: willhaben's own payment and shipping service. The seller picks one
// parcel size and carrier per ad; the buyer pays shipping and gets buyer protection.
const PAYLIVERY_API_URL = "https://paylivery-aggregator.willhaben.at/restapi/v2";

const ENDPOINTS = {
  // Options the logged-in user can choose from for this ad
  possibleOptions: (adId: string) => `${PAYLIVERY_API_URL}/p2pp/options/ad/${adId}/user/possible`,
  // Options currently saved on this ad
  selectedOptions: (adId: string) => `${PAYLIVERY_API_URL}/p2pp/options/ad/${adId}/user`,
  // PUT { adId, deliveryOptions: [optionUuid, ...addOnUuids] }, an empty list turns PayLivery off
  saveOptions: `${PAYLIVERY_API_URL}/p2pp/options/delivery`,
};

export const PARCEL_SIZES = ["XS", "S", "M", "L"] as const;
export type ParcelSize = (typeof PARCEL_SIZES)[number];

interface DeliveryOptionResponse {
  uuid: string;
  price: number;
  description: string;
  parcelInsurance: string;
  carrier: { description: string };
  parcelSize: { size: ParcelSize; longName: string };
}

interface OptionsResponse {
  deliveryOptions?: DeliveryOptionResponse[];
}

export interface PayLiveryOption {
  id: string;
  carrier: string;
  size: ParcelSize;
  sizeName: string;
  price: number;
  description: string;
  insurance: string;
}

export interface PayLiveryChoice {
  size: ParcelSize;
  // Carrier name as listed by the options, e.g. "Post", "Hermes", "dpd".
  // Optional if only one carrier offers the size.
  carrier?: string;
}

function toOption(option: DeliveryOptionResponse): PayLiveryOption {
  return {
    id: option.uuid,
    carrier: option.carrier.description,
    size: option.parcelSize.size,
    sizeName: option.parcelSize.longName,
    price: option.price,
    description: option.description,
    insurance: option.parcelInsurance,
  };
}

async function getOptions(url: string): Promise<ApiResponse<PayLiveryOption[]>> {
  const response = await apiClient.get<OptionsResponse>(url);
  if (!response.success) {
    return { success: false, error: response.error };
  }
  return { success: true, data: (response.data?.deliveryOptions ?? []).map(toOption) };
}

/** The PayLivery options that can be chosen for a listing. */
export async function getPossiblePayLiveryOptions(adId: string): Promise<ApiResponse<PayLiveryOption[]>> {
  return getOptions(ENDPOINTS.possibleOptions(adId));
}

/** The PayLivery options saved on a listing; empty if PayLivery is off. */
export async function getSelectedPayLiveryOptions(adId: string): Promise<ApiResponse<PayLiveryOption[]>> {
  return getOptions(ENDPOINTS.selectedOptions(adId));
}

/** Offer PayLivery with the given option, or turn it off with `null`. */
export async function setPayLiveryOption(adId: string, optionId: string | null): Promise<ApiResponse<void>> {
  return apiClient.put<void>(ENDPOINTS.saveOptions, {
    adId: Number(adId),
    deliveryOptions: optionId ? [optionId] : [],
  });
}

/**
 * Pick the option matching a parcel size and carrier (case-insensitive),
 * or the only option for that size if no carrier is given.
 */
export function resolvePayLiveryOption(
  options: PayLiveryOption[],
  choice: PayLiveryChoice
): ApiResponse<PayLiveryOption> {
  const forSize = options.filter((o) => o.size === choice.size);
  if (forSize.length === 0) {
    const sizes = [...new Set(options.map((o) => o.size))].join(", ");
    return {
      success: false,
      error: { code: "PAYLIVERY_SIZE_UNAVAILABLE", message: `No PayLivery option for size ${choice.size}. Sizes: ${sizes}` },
    };
  }

  const match = choice.carrier
    ? forSize.find((o) => o.carrier.toLowerCase() === choice.carrier!.toLowerCase())
    : forSize.length === 1
      ? forSize[0]
      : undefined;

  if (!match) {
    const carriers = forSize.map((o) => `${o.carrier} (€ ${o.price})`).join(", ");
    return {
      success: false,
      error: {
        code: "PAYLIVERY_CARRIER_AMBIGUOUS",
        message: choice.carrier
          ? `"${choice.carrier}" does not ship size ${choice.size}. Carriers: ${carriers}`
          : `Several carriers ship size ${choice.size}, set "carrier" to one of: ${carriers}`,
      },
    };
  }

  return { success: true, data: match };
}

/** Resolve a size/carrier choice against a listing's options and save it. */
export async function applyPayLiveryChoice(
  adId: string,
  choice: PayLiveryChoice
): Promise<ApiResponse<PayLiveryOption>> {
  const options = await getPossiblePayLiveryOptions(adId);
  if (!options.success || !options.data) {
    return { success: false, error: options.error };
  }

  const resolved = resolvePayLiveryOption(options.data, choice);
  if (!resolved.success || !resolved.data) {
    return resolved;
  }

  const saved = await setPayLiveryOption(adId, resolved.data.id);
  if (!saved.success) {
    return { success: false, error: saved.error };
  }

  return { success: true, data: resolved.data };
}
