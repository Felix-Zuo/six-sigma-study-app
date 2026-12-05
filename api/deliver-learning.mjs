import {handleCallback} from '@vercel/queue';
import {deliverQueued} from '../server/cloud-daily-jobs.mjs';

export default {fetch(request) {
  return handleCallback(item=>deliverQueued(item,{request}), {
    retry: (_error,metadata) => metadata.deliveryCount >= 12 ? {acknowledge:true} : {afterSeconds:Math.min(900, 30 * 2 ** Math.min(5,metadata.deliveryCount))}
  })(request);
}};
