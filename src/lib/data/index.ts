/**
 * Слой доступа к данным (п.0.4): один тонкий репозиторий на домен.
 *
 * Сегодня внутри — тот же Zustand + localStorage, что и был. Когда дойдёт
 * очередь до Supabase, поменяется реализация репозиториев, а не код экранов и
 * срезов, которые их вызывают. Бизнес-логика (`placement.ts`, `fulfillment.ts`)
 * остаётся чистыми функциями и про хранилище по-прежнему ничего не знает.
 */
export { catalogRepository } from "./catalogRepository";
export { chatRepository } from "./chatRepository";
export { fulfillmentRepository } from "./fulfillmentRepository";
export { placementRepository } from "./placementRepository";
export { requestsRepository } from "./requestsRepository";
export { backupRepository } from "./backupRepository";
export { staffRepository } from "./staffRepository";
export { payRepository } from "./payRepository";
export { workstationRepository } from "./workstationRepository";
export { switchRepository, type SwitchRequest } from "./switchRepository";
export { receivingAnswersRepository } from "./receivingAnswersRepository";
export { isStaleBill, sellerInvoicesRepository } from "./sellerInvoicesRepository";
export { usePendingOps, STUCK_MS, offlineLimitReached } from "./opQueue";
export { badgeRepository } from "./badgeRepository";
export { disputesRepository } from "./disputesRepository";
export { documentsRepository } from "./documentsRepository";
export { journalRepository } from "./journalRepository";
export type { Result } from "./result";
export type { BindConfirm } from "./deskServer";
