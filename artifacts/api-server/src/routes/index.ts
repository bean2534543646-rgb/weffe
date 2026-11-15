import { Router, type IRouter } from "express";
import healthRouter from "./health";
import { botStatus } from "../bot";

const router: IRouter = Router();

router.use(healthRouter);
// Public readiness only: no ticket contents, customer details, settings, or credentials.
router.get("/bot/status", (_req, res) => res.json(botStatus));

export default router;
