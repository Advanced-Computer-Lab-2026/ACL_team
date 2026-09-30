import { getWallet } from "../services/walletService.js";

export async function getMyWallet(req, res) {
  try {
    const wallet = await getWallet(req.user._id);
    return res.json(wallet);
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      code: "WALLET_FAILED",
      message: "Your wallet could not be loaded.",
    });
  }
}
