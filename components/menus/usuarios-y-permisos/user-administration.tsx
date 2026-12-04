'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Search, ShieldCheck, Users } from 'lucide-react';
import { COMPANY_ROLES } from '@/lib/compartido/company-policy';
import type { CompanyRole } from '@/lib/compartido/company-policy';
import type { ManagedUser } from '@/lib/menus/usuarios-y-permisos/project-access-store';
import styles from './user-administration.module.css';

type DirectoryUser = Pick<ManagedUser, 'email' | 'personId' | 'name' | 'corporateRole'>;
async function readResponse(response: Response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'No se pudo completar la solicitud.');
  return body;
}

export function UserAdministration({ currentEmail }: { currentEmail: string }) {
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const [user, setUser] = useState<ManagedUser | null>(null);
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [role, setRole] = useState<CompanyRole | ''>('');
  const [brands, setBrands] = useState<string[]>([]);
  const [brandSearch, setBrandSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (selectedEmail) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    const timer = window.setTimeout(() => {
      fetch('/api/admin/users?' + new URLSearchParams({ q: search }), { cache: 'no-store', signal: controller.signal })
        .then(readResponse).then(body => { setUsers(body.users); setHasMore(body.hasMore); })
        .catch(reason => { if (!controller.signal.aborted) { setUsers([]); setError(reason.message); } })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, selectedEmail]);

  useEffect(() => {
    if (!selectedEmail) return;
    const controller = new AbortController();
    setUser(null); setLoading(true); setError(''); setSuccess(''); setBrandSearch('');
    fetch('/api/admin/users?' + new URLSearchParams({ email: selectedEmail }), { cache: 'no-store', signal: controller.signal })
      .then(readResponse).then(body => {
        if (controller.signal.aborted) return;
        setUser(body.user); setRole(body.user.role ?? ''); setBrands(body.user.brands); setAvailableBrands(body.brands);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selectedEmail]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || saving) return;
    setSaving(true); setError(''); setSuccess('');
    try {
      const body = await readResponse(await fetch('/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, role, brands, expectedUpdatedAt: user.updatedAt }) }));
      setUser(body.user); setBrands(body.user.brands);
      setSuccess('Permisos guardados. Se aplicarán al ingresar y a las sesiones abiertas en un máximo de 30 segundos.');
      if (user.email === currentEmail) window.location.reload();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudieron guardar los permisos.'); }
    finally { setSaving(false); }
  }

  const visibleBrands = availableBrands.filter(brand => brand.toLocaleLowerCase('es').includes(brandSearch.toLocaleLowerCase('es')));
  const selectedCount = brands.filter(brand => availableBrands.includes(brand)).length;
  return <section className={styles.module} aria-labelledby="admin-title">
    <header className={styles.heading}>
      <div><span className={styles.eyebrow}>Control de acceso</span><h1 id="admin-title">Usuarios y permisos</h1>
        <p>{selectedEmail ? 'Configura el rol y las marcas disponibles para este usuario.' : 'Selecciona una persona activa para administrar su acceso al portal.'}</p></div>
      <span className={styles.adminBadge}><ShieldCheck size={16} aria-hidden="true" />Administración</span>
    </header>
    {selectedEmail && <button className={styles.back} type="button" disabled={saving} onClick={() => { setSelectedEmail(null); setUser(null); setError(''); setSuccess(''); }}>
      <ArrowLeft size={16} aria-hidden="true" />Volver a usuarios</button>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {success && <p className={styles.success} role="status"><Check size={18} aria-hidden="true" />{success}</p>}
    {!selectedEmail ? <div className={styles.card}>
      <div className={styles.listHeader}><div><h3><Users size={18} aria-hidden="true" />Directorio corporativo</h3><p>Personas activas en Talana</p></div>
        <label className={styles.search}><Search size={17} aria-hidden="true" /><span className={styles.srOnly}>Buscar por nombre o correo</span>
          <input type="search" placeholder="Buscar por nombre o correo" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
      {loading ? <p className={styles.empty} role="status">Cargando usuarios…</p> : users.length ? <>
        <div className={styles.tableWrap}><table><thead><tr><th>Usuario</th><th>Rol corporativo</th><th>Estado</th><th><span className={styles.srOnly}>Acción</span></th></tr></thead>
          <tbody>{users.map(person => <tr key={person.personId + person.email}><td><button type="button" className={styles.userLink} onClick={() => setSelectedEmail(person.email)}>
            <strong>{person.name || person.email}</strong><span>{person.email}</span></button></td><td>{person.corporateRole || 'Sin rol corporativo'}</td>
            <td><span className={styles.activeBadge}>Activo</span></td><td><button className={styles.openButton} type="button" aria-label={`Configurar permisos de ${person.name || person.email}`} onClick={() => setSelectedEmail(person.email)}><ArrowRight size={18} aria-hidden="true" /></button></td></tr>)}</tbody></table></div>
        <p className={styles.listFooter}>{users.length} usuarios{hasMore ? ' · Hay más resultados. Utiliza el buscador para encontrar al usuario.' : ''}</p>
      </> : <p className={styles.empty}>No se encontraron usuarios activos con esa búsqueda.</p>}
    </div> : loading ? <p className={styles.empty} role="status">Cargando permisos del usuario…</p> : user && <form onSubmit={save} className={styles.form}>
      <div className={styles.card}><div className={styles.person}><span className={styles.avatar}>{user.name.slice(0, 1).toUpperCase()}</span>
        <div><h3>{user.name}</h3><p>{user.email}</p></div><span className={styles.activeBadge}>Activo en Talana</span></div>
        <div className={styles.roleField}><label htmlFor="project-role">Rol en el portal</label>
          <select id="project-role" value={role} onChange={event => { setRole(event.target.value as CompanyRole); setSuccess(''); }} required disabled={saving}>
            <option value="" disabled>Selecciona un rol</option>{COMPANY_ROLES.map(item => <option key={item} value={item}>{item}</option>)}</select>
          <p>El rol guardado se aplicará a este portal. La persona debe permanecer activa en Talana.</p>
          {role === 'EJECUTIVO COMERCIAL' && <p>Acceso a todas las marcas y menús de consulta, sin acceso a Usuarios y permisos. No puede editar datos, guardar planes ni crear versiones.</p>}</div></div>
      <div className={styles.card}><div className={styles.listHeader}><div><h3>Marcas asignadas <span className={styles.count}>{selectedCount}</span></h3>
        <p>{role === 'ANALISTA COMERCIAL' ? 'El usuario solo podrá consultar y seleccionar estas marcas.' : 'La restricción por marcas se aplica al rol ANALISTA COMERCIAL. Los otros roles tienen acceso a todas las marcas.'}</p></div></div>
        <div className={styles.brandToolbar}><label className={styles.search}><Search size={17} aria-hidden="true" /><span className={styles.srOnly}>Buscar marcas</span>
          <input type="search" value={brandSearch} onChange={event => setBrandSearch(event.target.value)} placeholder="Buscar marcas" disabled={saving} /></label>
          <button type="button" onClick={() => setBrands([...new Set([...brands, ...visibleBrands])])} disabled={saving || !visibleBrands.length}>Seleccionar {brandSearch ? 'resultados' : 'todas'}</button>
          <button type="button" onClick={() => setBrands([])} disabled={saving || !brands.length}>Limpiar</button></div>
        <fieldset className={styles.brandGrid} disabled={saving}><legend className={styles.srOnly}>Seleccionar marcas autorizadas</legend>
          {visibleBrands.map(brand => <label key={brand} className={brands.includes(brand) ? styles.selectedBrand : ''}>
            <input type="checkbox" checked={brands.includes(brand)} onChange={event => { setBrands(current => event.target.checked ? [...current, brand] : current.filter(item => item !== brand)); setSuccess(''); }} />{brand}</label>)}
          {!visibleBrands.length && <p>No se encontraron marcas.</p>}</fieldset>
      </div>
      <footer className={styles.formFooter}><p>{role === 'ANALISTA COMERCIAL' ? `${selectedCount} marcas autorizadas para este usuario` : 'Acceso a todas las marcas según el rol seleccionado'}</p>
        <button className={styles.save} type="submit" disabled={saving || !role || (role === 'ANALISTA COMERCIAL' && !selectedCount)}><ShieldCheck size={17} aria-hidden="true" />{saving ? 'Guardando…' : 'Guardar permisos'}</button></footer>
    </form>}
  </section>;
}
