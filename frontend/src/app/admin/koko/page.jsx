'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminKoko from '../../../views/admin/AdminKoko';

export default function AdminKokoRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="sales">
      <AdminKoko />
    </ProtectedRoute>
  );
}
