'use client';
import ProtectedRoute from '../../../components/ProtectedRoute';
import AdminSalesByItem from '../../../views/admin/AdminSalesByItem';

export default function AdminSalesByItemRoute() {
  return (
    <ProtectedRoute roles={['admin', 'manager']} permission="finance">
      <AdminSalesByItem />
    </ProtectedRoute>
  );
}
