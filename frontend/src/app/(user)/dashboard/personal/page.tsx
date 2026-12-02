'use client';

import { PersonalWorkspace } from '@/components/admin/personal/PersonalWorkspace';
import { OWN_PERSONAL } from '@/components/admin/personal/usePersonal';

/**
 * La gestión personal del propio usuario: el mismo panel que usa el admin, sobre sus datos.
 * Las llamadas van a `/api/user/personal/*`, que el backend resuelve a la sesión.
 */
export default function MyPersonalManagement() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 pb-12 sm:px-8 sm:py-8">
      <PersonalWorkspace userId={OWN_PERSONAL} member />
    </main>
  );
}
