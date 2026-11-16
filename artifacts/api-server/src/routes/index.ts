import { Router, type IRouter } from 'express';
import glyphRouter from './glyph';
import glyphSystemRouter from './glyph-system';
import glyphGmailRouter from './glyph-gmail';
import glyphCalendarRouter from './glyph-calendar';
import glyphLibraryRouter from './glyph-library';
import glyphReadAccessRouter from './glyph-read-access';

const router: IRouter = Router();
router.use(glyphReadAccessRouter);

router.use(glyphSystemRouter);
router.use(glyphGmailRouter);
router.use(glyphCalendarRouter);
router.use(glyphLibraryRouter);
router.use(glyphRouter);

export default router;
