const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const {
  createTerm,
  updateTerm,
  getTerms,
  getTermById,
} = require('../controllers/academicTermController');

const router = express.Router();

// Every route below first checks the user is logged in (protect),
// then checks their role is Administrator (restrictTo).
router.use(protect, restrictTo('Administrator'));

router.get('/', getTerms);
router.get('/:id', getTermById);
router.post('/', createTerm);      // Requirement 16
router.put('/:id', updateTerm);    // Requirement 17

//meaning of this line
module.exports = router;

// In server.js / app.js:
// const termRoutes = require('./routes/termRoutes');
// app.use('/api/terms', termRoutes);x