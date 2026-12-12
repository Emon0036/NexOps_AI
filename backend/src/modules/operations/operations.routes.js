import {
  adjustmentBody,
  businessParams,
  customerBody,
  expenseBody,
  listQuery,
  orderBody,
  paymentBody,
  productBody,
  resourceParams,
  statusBody,
} from './operations.schemas.js';
import * as service from './operations.service.js';

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

/** @param {{ db: import('mysql2/promise').Pool }} deps */
export function operationsRoutes({ db }) {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/products',
      access: 'business',
      capability: 'products.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listProducts(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/products',
      access: 'business',
      capability: 'products.write',
      schemas: { params: businessParams, body: productBody },
      async handler(req, res) {
        res.status(201).json({
          product: await service.createProduct(db, req.membership, actor(req), req.valid.body),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/products/:id',
      access: 'business',
      capability: 'products.read',
      schemas: { params: resourceParams },
      async handler(req, res) {
        res.json({ product: await service.getProduct(db, req.membership, req.valid.params.id) });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/products/:id',
      access: 'business',
      capability: 'products.write',
      schemas: { params: resourceParams, body: productBody.partial() },
      async handler(req, res) {
        res.json({
          product: await service.updateProduct(
            db,
            req.membership,
            actor(req),
            req.valid.params.id,
            req.valid.body,
          ),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/inventory',
      access: 'business',
      capability: 'inventory.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listInventory(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/inventory/alerts',
      access: 'business',
      capability: 'inventory.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.listInventoryAlerts(db, req.membership));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/inventory/adjustments',
      access: 'business',
      capability: 'inventory.adjust',
      schemas: { params: businessParams, body: adjustmentBody },
      async handler(req, res) {
        res
          .status(201)
          .json(await service.adjustStock(db, req.membership, actor(req), req.valid.body));
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/customers',
      access: 'business',
      capability: 'customers.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listCustomers(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/customers',
      access: 'business',
      capability: 'customers.write',
      schemas: { params: businessParams, body: customerBody },
      async handler(req, res) {
        res.status(201).json({
          customer: await service.createCustomer(db, req.membership, actor(req), req.valid.body),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/customers/:id',
      access: 'business',
      capability: 'customers.read',
      schemas: { params: resourceParams },
      async handler(req, res) {
        res.json({ customer: await service.getCustomer(db, req.membership, req.valid.params.id) });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/customers/:id',
      access: 'business',
      capability: 'customers.write',
      schemas: {
        params: resourceParams,
        body: customerBody
          .partial()
          .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' }),
      },
      async handler(req, res) {
        res.json({
          customer: await service.updateCustomer(
            db,
            req.membership,
            actor(req),
            req.valid.params.id,
            req.valid.body,
          ),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/orders',
      access: 'business',
      capability: 'orders.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listOrders(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/orders',
      access: 'business',
      capability: 'orders.write',
      schemas: { params: businessParams, body: orderBody },
      async handler(req, res) {
        res.status(201).json({
          order: await service.createOrder(db, req.membership, actor(req), req.valid.body),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/orders/:id',
      access: 'business',
      capability: 'orders.read',
      schemas: { params: resourceParams },
      async handler(req, res) {
        res.json({ order: await service.getOrder(db, req.membership, req.valid.params.id) });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/orders/:id/status',
      access: 'business',
      capability: 'orders.write',
      schemas: { params: resourceParams, body: statusBody },
      async handler(req, res) {
        res.json({
          order: await service.changeOrderStatus(
            db,
            req.membership,
            actor(req),
            req.valid.params.id,
            req.valid.body.status,
          ),
        });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/orders/:id/payment-status',
      access: 'business',
      capability: 'orders.write',
      schemas: { params: resourceParams, body: paymentBody },
      async handler(req, res) {
        res.json({
          order: await service.changePaymentStatus(
            db,
            req.membership,
            actor(req),
            req.valid.params.id,
            req.valid.body.paymentStatus,
          ),
        });
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/expenses',
      access: 'business',
      capability: 'finance.read',
      schemas: { params: businessParams, query: listQuery },
      async handler(req, res) {
        res.json(await service.listExpenses(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/expenses',
      access: 'business',
      capability: 'finance.write',
      schemas: { params: businessParams, body: expenseBody },
      async handler(req, res) {
        res.status(201).json({
          expense: await service.createExpense(db, req.membership, actor(req), req.valid.body),
        });
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/expenses/:id',
      access: 'business',
      capability: 'finance.write',
      schemas: {
        params: resourceParams,
        body: expenseBody
          .partial()
          .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' }),
      },
      async handler(req, res) {
        res.json({
          expense: await service.updateExpense(
            db,
            req.membership,
            actor(req),
            req.valid.params.id,
            req.valid.body,
          ),
        });
      },
    },
    {
      method: 'delete',
      path: '/businesses/:businessId/expenses/:id',
      access: 'business',
      capability: 'finance.write',
      schemas: { params: resourceParams },
      async handler(req, res) {
        await service.deleteExpense(db, req.membership, actor(req), req.valid.params.id);
        res.status(204).end();
      },
    },
    {
      method: 'get',
      path: '/businesses/:businessId/analytics',
      access: 'business',
      capability: 'analytics.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.getAnalytics(db, req.membership));
      },
    },
  ];
}
