// 仅对腾讯云资源询价，按指定使用时长和出网假设计入成本，超预算则停止。
import { createHash, createHmac } from 'node:crypto'
const env = process.env,
  host = 'cvm.tencentcloudapi.com'
const hash = (x) => createHash('sha256').update(x).digest('hex')
const mac = (k, v) => createHmac('sha256', k).update(v).digest()
const c = env.TENCENTCLOUD_SECRET_ID,
  k = env.TENCENTCLOUD_SECRET_KEY
if (!c || !k) throw Error('Missing CAM credentials')
async function read(action, data) {
  if (!['DescribeImages', 'DescribeInstances', 'InquiryPriceRunInstances'].includes(action))
    throw Error('Read-only')
  const ts = Math.floor(Date.now() / 1000),
    date = new Date(ts * 1000).toISOString().slice(0, 10)
  const body = JSON.stringify(data),
    type = 'application/json; charset=utf-8'
  const canon = [
    'POST',
    '/',
    '',
    'content-type:' + type + '\nhost:' + host + '\n',
    'content-type;host',
    hash(body),
  ].join('\n')
  const scope = date + '/cvm/tc3_request',
    values = ['TC3-HMAC-SHA256', ts, scope, hash(canon)].join('\n')
  const signature = mac(mac(mac(mac('TC3' + k, date), 'cvm'), 'tc3_request'), values).toString('hex')
  const headers = {
    'Content-Type': type,
    'X-TC-Action': action,
    'X-TC-Timestamp': String(ts),
    'X-TC-Region': 'ap-guangzhou',
    'X-TC-Version': '2017-03-12',
    Authorization:
      'TC3-HMAC-SHA256 Credential=' +
      c +
      '/' +
      scope +
      ', SignedHeaders=content-type;host, Signature=' +
      signature,
  }
  if (env.TENCENTCLOUD_SECURITY_TOKEN) headers['X-TC-Token'] = env.TENCENTCLOUD_SECURITY_TOKEN
  const response = await fetch('https://' + host, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  const result = (await response.json()).Response
  if (result.Error) throw Error(action + ' ' + result.Error.Code)
  return result
}
const instances = await read('DescribeInstances', {
  Filters: [{ Name: 'instance-name', Values: ['app-studio-day'] }],
})
if (instances.TotalCount) throw Error('Existing demo found. Do not re-create.')
const images = await read('DescribeImages', {
  Filters: [{ Name: 'image-type', Values: ['PUBLIC_IMAGE'] }],
  Limit: 100,
})
const img = images.ImageSet.find((i) => /Ubuntu.*24[.]04.*64/i.test(i.ImageName))
if (!img) throw Error('No eligible image')
const res = await read('InquiryPriceRunInstances', {
  Placement: { Zone: 'ap-guangzhou-6' },
  ImageId: img.ImageId,
  InstanceType: 'S5.MEDIUM2',
  InstanceCount: 1,
  InstanceChargeType: 'POSTPAID_BY_HOUR',
  SystemDisk: { DiskType: 'CLOUD_PREMIUM', DiskSize: 50 },
  InternetAccessible: {
    InternetChargeType: 'TRAFFIC_POSTPAID_BY_HOUR',
    InternetMaxBandwidthOut: 2,
    PublicIpAssigned: true,
  },
})
console.log(JSON.stringify({ image: img.ImageId, price: res.Price }, null, 2))

const rate = res.Price.InstancePrice
const hourly = rate?.UnitPrice
if (
  !Number.isFinite(hourly) ||
  hourly <= 0 ||
  rate.ChargeUnit !== 'HOUR' ||
  (rate.Currency && rate.Currency !== 'CNY')
)
  throw Error('Unverified unit, currency or hourly price')
const network = res.Price.BandwidthPrice
if (network?.ChargeUnit !== 'GB' || !Number.isFinite(network.UnitPrice) || network.UnitPrice < 0)
  throw Error('Invalid outbound price')
const estimate = 72 * hourly + network.UnitPrice
console.log('72h CNY estimate with system disk and 1 GB outbound', estimate.toFixed(2))
if (estimate > 10) throw Error('Exceeds approved 10 CNY estimate')
