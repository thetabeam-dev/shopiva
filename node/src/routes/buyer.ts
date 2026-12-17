import express from "express";
import { verifyToken } from "../middleware/auth.js";
import { GetBuyerOrdersController, GetBuyerOrderByIdController, GetBuyerAwaitingShippingQuoteController, PostBuyerPayAcceptedOrderController, GetOrderIdByReferenceController } from "../controllers/buyer/orders.js";
import { GetBuyerReturnsController, GetBuyerReturnByIdController } from "../controllers/buyer/returns.js";
import {
  BackfillBuyerDisputesFromOrdersController,
  GetBuyerDisputesController,
  GetBuyerDisputeByIdController,
  CreateBuyerDisputeController,
} from "../controllers/buyer/disputes.js";
import {
  DeleteBuyerCartLineController,
  GetBuyerCartController,
  GetBuyerCartProductShopId,
  PatchBuyerCartLineController,
  PostBuyerCartController,
} from "../controllers/buyer/cart.js";
import {
  ClearVendorOrderController,
  DeleteVendorOrderLineController,
  GetVendorOrderController,
  PatchVendorOrderLineController,
  PostVendorOrderController,
} from "../controllers/buyer/vendorOrder.js";
import { PostBuyerCheckoutConfirmPaymentController, PostBuyerUnpaidOrderController, PostCheckoutWalletCompleteController, PostCheckoutWalletController, PostCheckoutWalletStatusController } from "../controllers/buyer/checkout.js";
import { CompleteCheckoutController } from "../controllers/webhooks/paystack.js";
import {
  PostBuyerShopReviewController,
  GetBuyerProductPendingReviewsController,
  PostBuyerProductReviewController,
} from "../controllers/buyer/review.js";
import {
  disputeEvidenceUploadMiddleware,
  UploadDisputeEvidenceController,
} from "../controllers/buyer/disputeEvidenceUpload.js";
import {
  GetBuyerRecentlyViewedController,
  PostBuyerProductViewController,
} from "../controllers/buyer/productHistory.js";
import {
  GetBuyerRecentlyViewedShopsController,
  PostBuyerShopViewController,
} from "../controllers/buyer/shopHistory.js";
import {
  GetBuyerInvoiceByIdController,
  GetBuyerInvoicesController,
  PostBuyerInvoiceRequestController,
} from "../controllers/buyer/invoices.js";

const BuyerRouter = express.Router();
// /buyer/cart/${productId}/shopId
BuyerRouter.get("/buyer/cart", verifyToken, GetBuyerCartController);
BuyerRouter.get("/buyer/cart/:productId", verifyToken, GetBuyerCartProductShopId);
BuyerRouter.post("/buyer/cart", verifyToken, PostBuyerCartController);
BuyerRouter.patch("/buyer/cart/:cartItemId", verifyToken, PatchBuyerCartLineController);
BuyerRouter.delete("/buyer/cart/:cartItemId", verifyToken, DeleteBuyerCartLineController);

BuyerRouter.get("/buyer/vendor-order", verifyToken, GetVendorOrderController);
BuyerRouter.post("/buyer/vendor-order", verifyToken, PostVendorOrderController);
BuyerRouter.patch("/buyer/vendor-order/:lineId", verifyToken, PatchVendorOrderLineController);
BuyerRouter.delete("/buyer/vendor-order/shop/:shopId", verifyToken, ClearVendorOrderController);
BuyerRouter.delete("/buyer/vendor-order/:lineId", verifyToken, DeleteVendorOrderLineController);

BuyerRouter.post("/buyer/checkout/wallet", PostCheckoutWalletController);
BuyerRouter.post("/buyer/checkout/wallet/status", PostCheckoutWalletStatusController);
BuyerRouter.post("/buyer/checkout/wallet/complete", PostCheckoutWalletCompleteController);
BuyerRouter.post("/buyer/checkout/unpaid-order", verifyToken, PostBuyerUnpaidOrderController);
BuyerRouter.post("/buyer/checkout/confirm-payment", verifyToken, PostBuyerCheckoutConfirmPaymentController);
BuyerRouter.post("/buyer/checkout/complete", verifyToken, CompleteCheckoutController);

BuyerRouter.post("/buyer/orders/:orderId/pay", verifyToken, PostBuyerPayAcceptedOrderController);
BuyerRouter.get("/buyer/orders", verifyToken, GetBuyerOrdersController);
BuyerRouter.get("/orders/by-reference/:reference", verifyToken, GetOrderIdByReferenceController);
BuyerRouter.get("/buyer/products/:productId/awaiting-shipping-quote", verifyToken, GetBuyerAwaitingShippingQuoteController);
BuyerRouter.get("/buyer/orders/:orderId", verifyToken, GetBuyerOrderByIdController);
BuyerRouter.get("/buyer/returns", verifyToken, GetBuyerReturnsController);
BuyerRouter.get("/buyer/returns/:returnId", verifyToken, GetBuyerReturnByIdController);
BuyerRouter.get("/buyer/disputes", verifyToken, GetBuyerDisputesController);
BuyerRouter.get("/buyer/disputes/:disputeId", verifyToken, GetBuyerDisputeByIdController);
BuyerRouter.post("/buyer/disputes", verifyToken, CreateBuyerDisputeController);
BuyerRouter.post("/buyer/disputes/from-orders", verifyToken, BackfillBuyerDisputesFromOrdersController);
BuyerRouter.post(
  "/buyer/disputes/evidence-upload",
  verifyToken,
  disputeEvidenceUploadMiddleware,
  UploadDisputeEvidenceController
);
BuyerRouter.get("/buyer/recently-viewed", verifyToken, GetBuyerRecentlyViewedController);
BuyerRouter.post("/buyer/recently-viewed", verifyToken, PostBuyerProductViewController);
BuyerRouter.get("/buyer/recently-viewed-shops", verifyToken, GetBuyerRecentlyViewedShopsController);
BuyerRouter.post("/buyer/recently-viewed-shops", verifyToken, PostBuyerShopViewController);
BuyerRouter.get("/buyer/product-pending-reviews", verifyToken, GetBuyerProductPendingReviewsController);
BuyerRouter.post("/buyer/shop-review", verifyToken, PostBuyerShopReviewController);
BuyerRouter.post("/buyer/product-review", verifyToken, PostBuyerProductReviewController);

BuyerRouter.post("/buyer/invoices/request", verifyToken, PostBuyerInvoiceRequestController);
BuyerRouter.get("/buyer/invoices", verifyToken, GetBuyerInvoicesController);
BuyerRouter.get("/buyer/invoices/:invoiceId", verifyToken, GetBuyerInvoiceByIdController);

export default BuyerRouter;
