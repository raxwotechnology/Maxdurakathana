'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminBilling from '../../../views/admin/AdminBilling';

export default function AdminBillingRoute() {
  return (
    <ProtectedRoute roles={['admin']} permission="sales">
      <AdminBilling />
    </ProtectedRoute>
  );
}
