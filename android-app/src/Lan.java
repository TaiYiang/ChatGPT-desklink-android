package app.desklink.mobile;

import android.content.Context;
import android.net.*;
import java.io.IOException;
import java.net.*;

// Scope direct LAN invitations to a connected Wi-Fi subnet when available.
// No process binding, network requests, system route or VPN settings changes.
final class Lan {
    private static boolean onLink(LinkAddress link,InetAddress endpoint){
        byte[] local=link.getAddress().getAddress(),target=endpoint.getAddress();
        if(local.length!=4||target.length!=4||link.getPrefixLength()==0||link.getPrefixLength()>32)return false;
        for(int i=0;i<link.getPrefixLength();i++)
            if(((local[i/8]^target[i/8])&(128>>(i%8)))!=0)return false;
        return true;
    }
    @SuppressWarnings("deprecation")
    static Socket connect(Context context,Inet4Address target,byte[] link,int port)throws IOException{
        ConnectivityManager cm=context.getSystemService(ConnectivityManager.class);
        Network active=cm.getActiveNetwork(),best=null;
        String adapter=null;
        int bestScore=-1;
        for(Network network:cm.getAllNetworks()){
            NetworkCapabilities caps=cm.getNetworkCapabilities(network);
            if(caps==null||!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||
               !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN))continue;
            LinkProperties props=cm.getLinkProperties(network);
            if(props==null||props.getInterfaceName()==null)continue;
            int prefix=0;
            boolean v6=false;
            for(LinkAddress address:props.getLinkAddresses()){
                if(onLink(address,target))prefix=Math.max(prefix,address.getPrefixLength());
                if(address.getAddress() instanceof Inet6Address&&address.getAddress().isLinkLocalAddress())v6=true;
            }
            if(link==null?prefix==0:!v6)continue;
            int score=(prefix>0?128:0)+prefix+(network.equals(active)?64:0);
            if(score>bestScore){best=network;adapter=props.getInterfaceName();bestScore=score;}
        }
        if(best==null)throw new NoRouteToHostException("no_matching_wifi");
        InetAddress host=target;
        if(link!=null){
            NetworkInterface nic=NetworkInterface.getByName(adapter);
            if(nic==null||nic.getIndex()<=0)throw new NoRouteToHostException();
            host=Inet6Address.getByAddress(null,link,nic.getIndex());
        }
        // Scope this socket only. Never bind the process or change system network preferences.
        return DirectLan.connect(best.getSocketFactory().createSocket(),host,port);
    }
}
