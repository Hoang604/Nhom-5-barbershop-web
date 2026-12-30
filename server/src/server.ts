import { createApp } from "./app.js";
import { config } from "./config.js";
import { createBookingsRouter } from "./modules/bookings/booking.routes.js";
import { tempBarberAvailabilityPolicy } from "./modules/bookings/temp-availability-policy.js";

const app = createApp({
  mountExtraRoutes(apiV1Router) {
    apiV1Router.use(createBookingsRouter(tempBarberAvailabilityPolicy));
  },
});

app.listen(config.port, () => {
  console.log(
    `Server started on port ${config.port} (http://localhost:${config.port})`,
  );
});