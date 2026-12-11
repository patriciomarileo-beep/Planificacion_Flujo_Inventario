'use client';
import { createContext, useContext } from 'react';
import { planningDataCache } from './planning-data-cache';

/** The provider selects the cache; consumers must never capture a module-wide model. */
export const PlanningDataCacheContext=createContext(planningDataCache);
export function usePlanningDataCache(){return useContext(PlanningDataCacheContext);}
