'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminImeiStock from '../../../views/admin/AdminImeiStock';

export default function AdminImeiStockRoute() {
  return (
    <ProtectedRoute roles={['admin', 'manager', 'stockEmployee', 'cashier']}>
      <AdminImeiStock />
    </ProtectedRoute>
  );
}
