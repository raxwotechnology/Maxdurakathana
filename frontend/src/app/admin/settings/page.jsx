'use client';
import { Suspense } from 'react';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminSettings from '../../../views/admin/AdminSettings';

export default function AdminSettingsRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="settings">
      {/* AdminSettings reads ?tab= via useSearchParams, which Next requires inside Suspense */}
      <Suspense fallback={null}>
        <AdminSettings />
      </Suspense>
    </ProtectedRoute>
  );
}
