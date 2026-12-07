

export interface NewOrder{
    customer_id: string; 
    shop_id: string; 
    amount_paid: number; 
    shipping_fee: number; 
    tax: number; 
    charges: number; 
    total_paid: number; 
    currency: string; 
    fulfillment_status: string; 
    escrow_status: string; 
    payment_status: string; 
    shipping_address: string; 
    payment_reference: string; 
    shipping_method: string; 
    tracking_number: string;
    /** Platform promo discount in naira (buyer pays less; vendor goods stay full). */
    discount_amount?: number;
    promo_name?: string | null;
    /** Platform free-shipping subsidy in naira (buyer pays less; vendor shipping stays full). */
    shipping_subsidy?: number;
}

export interface OrderEvents{
    order_id: string,
    event_type: string,
    stage: string,
    actor_type: "customer" | "vendor" | "system",
    actor_id: string,
    outcome: "success" | "failure",
    notes: string,
    meta: string
}

export interface OrderItem{
    order_id: string,
    item_id: string,
    units: number,
    unit_price: number,
    total_price: number,
}