import { useCallback, useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { Order, User, View } from '../types/marketplace';

export function useOrdersData(view: View, token: string, user: User | null) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotal, setOrdersTotal] = useState(0);

  const loadOrders = useCallback(async () => {
    if (!token || !user) return;
    setOrdersLoading(true);
    setOrdersError('');
    try {
      const data = await request<{ items: Order[]; total: number }>(`/orders?page=${ordersPage}&limit=20&customerOnly=true`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setOrders(data.items.filter((order) => order.customerId === user.id));
      setOrdersTotal(data.total);
    } catch (err) {
      setOrdersError(err instanceof Error ? err.message : 'Impossible de charger les commandes.');
    } finally {
      setOrdersLoading(false);
    }
  }, [ordersPage, token, user]);

  useEffect(() => {
    if (view === 'orders') void loadOrders();
  }, [view, loadOrders]);

  return { orders, setOrders, ordersLoading, ordersError, ordersPage, ordersTotal, setOrdersPage, loadOrders };
}
