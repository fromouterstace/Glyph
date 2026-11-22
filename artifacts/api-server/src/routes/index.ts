import { Router, type IRouter } from 'express';
import glyphRouter from './glyph';
import glyphSystemRouter from './glyph-system';
import glyphGmailRouter from './glyph-gmail';
import glyphCalendarRouter from './glyph-calendar';
import glyphLibraryRouter from './glyph-library';
import glyphSequencesRouter from './glyph-sequences';
import glyphSlackRouter from './glyph-slack';
import glyphCrmRouter from './glyph-crm';

const router: IRouter = Router();

router.use(glyphSystemRouter);
router.use(glyphGmailRouter);
router.use(glyphCalendarRouter);
router.use(glyphLibraryRouter);
router.use(glyphSequencesRouter);
router.use(glyphSlackRouter);
router.use(glyphCrmRouter);
router.use(glyphRouter);

export default router;
