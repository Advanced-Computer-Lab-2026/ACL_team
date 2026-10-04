import express from "express";
import multer from 'multer';
import { protect, restrictTo } from "../middleware/auth.js";
import {
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
} from "../controllers/coursesController.js";
import importCourses from '../controllers/courseImportController.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });
router.use(protect, restrictTo('administrator'));

router.get('/', getCourses);          // Requirement 19 (list + filter/search)
router.get('/:id', getCourseById);    // Requirement 19 (details)
router.post('/', createCourse); 
router.post('/import', upload.single('file'), importCourses);      // Requirement 18
router.put('/:id', updateCourse);     // Requirement 20
router.delete('/:id', deleteCourse);  // Requirement 21

export default router;

// In server.js / app.js:
// const courseRoutes = require('./routes/courseRoutes');
// app.use('/api/courses', courseRoutes);