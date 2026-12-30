import { createApp } from "./app.js";
import { config } from "./config.js";
import { adminStaffRouter } from "./modules/admin-staff/admin-staff.routes.js";
import { barberAvailabilityPolicy } from "./modules/barber-schedule/availability-policy.js";
import { createBookingsRouter } from "./modules/bookings/booking.routes.js";
import { catalogRouter } from "./modules/catalog/catalog.routes.js";
import { shopRouter } from "./modules/shop/shop.routes.js";

const app = createApp({
  mountExtraRoutes(apiV1Router) {
    apiV1Router.use(shopRouter);
    apiV1Router.use(catalogRouter);
    apiV1Router.use(adminStaffRouter);
    apiV1Router.use(createBookingsRouter(barberAvailabilityPolicy));
  },
});

app.listen(config.port, () => {
  console.log(
    `Server started on port ${config.port} (http://localhost:${config.port})`,
  );
});