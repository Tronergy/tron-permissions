import { diagnoseSigner } from 'tron-permissions'

// Key 0 of the public test phrase "test test ... junk". Somebody has replaced its owner.
const address = 'TWer2Ygk5TEheHp3TPuYeqxmB6SsGZmaL6'

const response = await fetch('https://tron-rpc.publicnode.com/wallet/getaccount', {
  method: 'POST',
  body: JSON.stringify({ address, visible: true }),
})

console.log(
  diagnoseSigner({
    account: await response.json(),
    signerAddresses: [address], // with TronWeb: [tronWeb.trx.ecRecover(signedTransaction)].flat()
    contractType: 'TransferContract', // signedTransaction.raw_data.contract[0].type
    permissionId: 0, // signedTransaction.raw_data.contract[0].Permission_id
  }),
)
