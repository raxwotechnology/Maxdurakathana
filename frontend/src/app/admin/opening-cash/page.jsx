'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminOpeningCash from '../../../views/admin/AdminOpeningCash';

export default function AdminOpeningCashRoute() {
  return (
    <ProtectedRoute roles={['admin', 'manager']}>
      <AdminOpeningCash />
    </ProtectedRoute>
  );
}
