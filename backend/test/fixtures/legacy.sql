-- A small copy of the old Prisma schema with sample rows, for testing scripts/import-legacy.ts
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN','ADMIN','CUSTOMER','DELIVERY_PARTNER','CHEF');
CREATE TABLE "User" (id text PRIMARY KEY, email text UNIQUE, password text, name text, phone text, role "Role", "isActive" boolean, "isLoyalty" boolean, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "Address" (id text PRIMARY KEY, "userId" text, type text, "isCurrentLocation" boolean, "displayName" text, "fullName" text, phone text, line1 text, line2 text, city text, state text, pin text, lat float8, lng float8, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "Ingredient" (id text PRIMARY KEY, name text, unit text, "availableQty" float8);
CREATE TABLE "Dish" (id text PRIMARY KEY, name text, "imageUrl" text, description text, price int, "isActive" boolean, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "Product" (id text PRIMARY KEY, name text, "imageUrl" text, description text, price int, "isActive" boolean, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "CartItem" (id text PRIMARY KEY, "userId" text, "dishId" text, "productId" text, quantity int, "createdAt" timestamp(3));
CREATE TABLE "MealPlan" (id text PRIMARY KEY, name text, description text, "imageUrl" text, price int, "isActive" boolean, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "MealPlanDish" (id text PRIMARY KEY, "mealPlanId" text, "dishId" text);
CREATE TABLE "Campaign" (id text PRIMARY KEY, name text, description text, "imageUrl" text, "costAmount" int, "startDate" timestamp(3), "endDate" timestamp(3), status text, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "CampaignContribution" (id text PRIMARY KEY, "campaignId" text, "customerId" text, amount int, status text, "createdAt" timestamp(3));
CREATE TABLE "TimeSlot" (id text PRIMARY KEY, day text, "startTime" text, "endTime" text, "isActive" boolean, "createdAt" timestamp(3));
CREATE TABLE "Subscription" (id text PRIMARY KEY, "customerId" text, "mealPlanId" text, "timeSlotId" text, "startDate" timestamp(3), "endDate" timestamp(3), "isAutoRenew" boolean, status text, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "Order" (id text PRIMARY KEY, "customerId" text, "timeSlotId" text, "subscriptionId" text, "deliveryDate" timestamp(3), status text, "deliveryFullName" text, "deliveryPhone" text, "deliveryLine1" text, "deliveryLine2" text, "deliveryCity" text, "deliveryState" text, "deliveryPin" text, "deliveryLat" float8, "deliveryLng" float8, "deliveryAddressType" text, "createdAt" timestamp(3), "updatedAt" timestamp(3));
CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text, "dishId" text, "productId" text, quantity int);
CREATE TABLE "Settlement" (id text PRIMARY KEY, "orderId" text UNIQUE, "totalAmount" int, "paidAmount" int, status text);
CREATE TABLE "Payment" (id text PRIMARY KEY, "settlementId" text, amount int, method text, "paidAt" timestamp(3), note text);
CREATE TABLE "Notification" (id text PRIMARY KEY, "userId" text, type text, title text, body text, "orderId" text, "isRead" boolean, "createdAt" timestamp(3));

INSERT INTO "User" VALUES
 ('cuidadmin', 'boss@example.com', '$2b$12$VafwpdrTnP4NRS0eJiZHeOxzFnSHIF2DDPJS/c6IUuI9kBUHOALy.', 'Boss', NULL, 'SUPER_ADMIN', true, false, now(), now()),
 ('cuidcust1', 'Priya@Example.com', '$2b$12$VafwpdrTnP4NRS0eJiZHeOxzFnSHIF2DDPJS/c6IUuI9kBUHOALy.', 'Priya', '+919000000001', 'CUSTOMER', true, true, now(), now()),
 ('cuidchef1', 'chef@example.com', '$2b$12$VafwpdrTnP4NRS0eJiZHeOxzFnSHIF2DDPJS/c6IUuI9kBUHOALy.', 'Chef', NULL, 'CHEF', true, false, now(), now());
INSERT INTO "Address" VALUES
 ('adr1', 'cuidcust1', 'HOME', false, NULL, 'Priya', '+919000000001', '1 Main Rd', NULL, 'Bengaluru', 'Karnataka', '560092', 13.0, 77.5, now(), now()),
 ('adr2', 'cuidcust1', 'HOME', true, 'Sahakar Nagar', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 13.06, 77.58, now(), now());
INSERT INTO "Ingredient" VALUES ('ing1', 'Chicken', 'kg', 10);
INSERT INTO "Dish" VALUES ('dish1', 'Classic Chicken Bowl', 'https://nomnomtails.com/storage/dog-dash/products/dish1/a.avif', 'Fresh', 3500, true, now(), now());
INSERT INTO "Product" VALUES ('prod1', 'Organ Boost', NULL, 'Weekly', 19900, true, now(), now());
INSERT INTO "CartItem" VALUES ('ci1', 'cuidcust1', 'dish1', NULL, 2, now());
INSERT INTO "MealPlan" VALUES ('plan1', 'Monthly Bowl', 'Daily bowls', 'https://nomnomtails.com/storage/dog-dash/meal-plans/plan1/b.avif', 105000, true, now(), now());
INSERT INTO "MealPlanDish" VALUES ('mpd1', 'plan1', 'dish1');
INSERT INTO "TimeSlot" VALUES ('slot1', 'MONDAY', '07:00', '09:00', true, now());
INSERT INTO "Subscription" VALUES ('sub1', 'cuidcust1', 'plan1', 'slot1', '2026-11-01', '2026-11-30', true, 'ACTIVE', now(), now());
INSERT INTO "Order" VALUES
 ('ord1', 'cuidcust1', 'slot1', NULL, '2026-11-02', 'DELIVERED', 'Priya', '+919000000001', '1 Main Rd', NULL, 'Bengaluru', 'Karnataka', '560092', 13.0, 77.5, 'HOME', now(), now()),
 ('ord2', 'cuidcust1', 'slot1', NULL, '2026-11-08 18:30:00', 'AWAITING_APPROVAL', 'Priya', '+919000000001', '1 Main Rd', NULL, 'Bengaluru', 'Karnataka', '560092', 13.0, 77.5, 'HOME', now(), now());
INSERT INTO "OrderItem" VALUES ('oi1', 'ord1', 'dish1', NULL, 2), ('oi2', 'ord1', NULL, 'prod1', 1), ('oi3', 'ord2', 'dish1', NULL, 1);
INSERT INTO "Settlement" VALUES ('st1', 'ord1', 26900, 26900, 'SETTLED'), ('st2', 'ord2', 3500, 0, 'UNSETTLED');
INSERT INTO "Payment" VALUES ('pay1', 'st1', 26900, 'UPI', now(), NULL);
INSERT INTO "Campaign" VALUES ('camp1', 'Vaccinate', NULL, NULL, 25000, now(), NULL, 'ACTIVE', now(), now());
INSERT INTO "CampaignContribution" VALUES ('cc1', 'camp1', 'cuidcust1', 25000, 'SUCCESS', now());
