export const ALL_BRANDS_VALUE = '__ALL_BRANDS__';
export const ALL_BRANDS_LABEL = 'Todas las marcas';
export const ALL_CLASSES_VALUE = '__ALL_CLASSES__';
export const ALL_CLASSES_LABEL = 'Todas las clases';

export interface ConsolidationInfo {
  brands: string[];
  contributingBrands: string[];
  classes: string[];
  contributingClasses: string[];
  classesWithoutStock: string[];
  allBrands: boolean;
  allClasses: boolean;
  partialMonths: number;
  missingSegmentMonths: number;
  noSignalSegmentMonths: number;
  duplicateSegmentMonths: number;
}
