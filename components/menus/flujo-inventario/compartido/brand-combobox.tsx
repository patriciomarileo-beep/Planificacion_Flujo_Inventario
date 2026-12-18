'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

import { ALL_BRANDS_LABEL, ALL_BRANDS_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { normalizeBrandSearch } from './brand-search';
import styles from './flujo-inventario.module.css';

interface BrandComboboxProps {
  brands: readonly string[];
  value: readonly string[];
  disabled: boolean;
  placeholder: string;
  includeAllBrands?: boolean;
  onChange: (brands: string[]) => void;
}

export function BrandCombobox({ brands, value, disabled, placeholder, includeAllBrands = false, onChange }: BrandComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const options = useMemo(() => [
    ...(includeAllBrands ? [{ value: ALL_BRANDS_VALUE, label: ALL_BRANDS_LABEL }] : []),
    ...brands.map((brand) => ({ value: brand, label: brand })),
  ], [brands, includeAllBrands]);
  const results = useMemo(() => {
    const term = normalizeBrandSearch(search);
    return term ? options.filter((option) => normalizeBrandSearch(option.label).includes(term)) : options;
  }, [options, search]);
  const listId = `${id}-brands`;
  const allSelected = brands.length > 0 && brands.every(brand => value.includes(brand));
  const isSelected = (option: string) => option === ALL_BRANDS_VALUE ? allSelected : value.includes(option);

  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();
    function onOutsidePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setSearch('');
      }
    }
    document.addEventListener('pointerdown', onOutsidePointer);
    return () => document.removeEventListener('pointerdown', onOutsidePointer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    listRef.current?.querySelectorAll('[role="option"]')[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen, results]);

  function close(restoreFocus: boolean) {
    setIsOpen(false);
    setSearch('');
    setActiveIndex(0);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function open() {
    if (disabled) return;
    setSearch('');
    setActiveIndex(includeAllBrands ? 0 : Math.max(0, options.findIndex((option) => isSelected(option.value))));
    setIsOpen(true);
  }

  function select(brand: string) {
    onChange(brand === ALL_BRANDS_VALUE ? allSelected ? [] : [...brands]
      : value.includes(brand) ? value.filter(item => item !== brand) : [...value, brand]);
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, Math.min(index + 1, results.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, results.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (results[activeIndex]) select(results[activeIndex].value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    }
  }

  return <div className={styles.filterField} ref={rootRef}>
    <span id={`${id}-label`}>Marca</span>
    <div className={styles.brandSelector}>
      <button ref={triggerRef} className={styles.brandTrigger} type={'button'} disabled={disabled}
        aria-haspopup={'listbox'} aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => isOpen ? close(false) : open()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!isOpen) open();
          }
        }}>
        <span id={`${id}-value`} className={styles.brandValue}>{includeAllBrands && allSelected ? ALL_BRANDS_LABEL : value.length === 1 ? value[0] : value.length > 1 ? `${value.length} marcas seleccionadas` : placeholder}</span>
        <ChevronDown size={16} aria-hidden={'true'} />
      </button>
      {isOpen && <div className={styles.brandPopover}>
        <div className={styles.brandSearch}>
          <Search size={16} aria-hidden={'true'} />
          <input ref={inputRef} type={'search'} role={'combobox'} aria-label={'Buscar marca'}
            aria-autocomplete={'list'} aria-expanded={true} aria-controls={listId}
            aria-activedescendant={results.length ? `${id}-option-${activeIndex}` : undefined}
            placeholder={'Buscar marca'} value={search}
            onChange={(event) => { setSearch(event.target.value); setActiveIndex(0); }}
            onKeyDown={onSearchKeyDown} />
        </div>
        <ul ref={listRef} id={listId} className={styles.brandOptions} role={'listbox'} aria-multiselectable={true} aria-label={'Marcas disponibles'}>
          {results.map((option, index) => <li key={option.value} id={`${id}-option-${index}`} role={'option'}
            aria-selected={isSelected(option.value)} className={index === activeIndex ? styles.activeBrandOption : undefined}
            onMouseEnter={() => setActiveIndex(index)} onMouseDown={(event) => event.preventDefault()}
            onClick={() => select(option.value)}>
            <span className={styles.brandCheckbox} aria-hidden={'true'}>{isSelected(option.value) && <Check size={14} strokeWidth={3} />}</span>
            <span>{option.label}</span>
          </li>)}
          {results.length === 0 && <li className={styles.brandNoResults}>No se encontraron marcas</li>}
        </ul>
        <div className={styles.brandFooter}>
          <span>{value.length === 1 ? '1 marca seleccionada' : `${value.length} marcas seleccionadas`}</span>
          <button type="button" className={styles.brandDone} onClick={() => close(true)}>Listo</button>
        </div>
      </div>}
    </div>
  </div>;
}
